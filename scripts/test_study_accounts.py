"""Tests for study_accounts.py - who it makes, who it removes, and that it
never touches anyone else.

    python -m unittest discover -s scripts
"""
import sys
import unittest
from contextlib import redirect_stdout
from io import StringIO
from unittest.mock import patch

import study_accounts
from study_accounts import PER_TOKEN, account, split_by_existing, study_people


class People(unittest.TestCase):
    def test_200_usernames_and_all_different(self):
        people = study_people()
        self.assertEqual(len(people), 200)
        self.assertEqual(len({p["username"] for p in people}), 200)

    def test_usernames_are_what_the_start_page_shows(self):
        # start.test.ts checks the page's first one is the same.
        self.assertEqual(study_people()[0], {"username": "amber.badger", "firstName": "Amber", "lastName": "Badger"})

    def test_an_account_has_the_password_given_and_no_profile_page_to_fill_in(self):
        user = account(study_people()[0], "a long one")
        self.assertEqual(user["credentials"], [{"type": "password", "value": "a long one", "temporary": False}])
        self.assertTrue(all(user[key] for key in ("enabled", "emailVerified", "firstName", "lastName", "email")))


class FakeKeycloak:
    """Enough of keycloak_admin to run main() on. Each token does PER_TOKEN changes, like one running out."""

    def __init__(self, *usernames):
        self.users = {name: {"id": f"id-{name}", "username": name} for name in usernames}
        self.passwords = {}
        self.left = 0

    def admin_token(self, *_):
        self.left = PER_TOKEN
        return "token"

    def spend(self):
        self.left -= 1
        assert self.left >= 0, "the token ran out"

    def list_users(self, *_):
        return list(self.users.values())

    def create_user(self, _keycloak, _realm, _token, user):
        self.spend()
        if user["username"] in self.users:
            return False
        self.users[user["username"]] = {"id": f"id-{user['username']}", "username": user["username"]}
        self.passwords[user["username"]] = user["credentials"][0]["value"]
        return True

    def delete_user(self, _keycloak, _realm, _token, user_id):
        self.spend()
        return self.users.pop(user_id.removeprefix("id-"), None) is not None


OTHERS = ("alice", "ewan", "service-account-realtime-hub", "sim1", "amber")


class Main(unittest.TestCase):
    def run_main(self, keycloak, *arguments, password="a long one"):
        said = StringIO()
        fakes = {name: getattr(keycloak, name) for name in ("admin_token", "list_users", "create_user", "delete_user")}
        with (patch.multiple(study_accounts, **fakes), patch.object(sys, "argv", ["study_accounts.py", *arguments]),
              patch.dict("os.environ", {"STUDY_PASSWORD": password}), redirect_stdout(said)):
            study_accounts.main()
        return said.getvalue()

    def test_changes_nothing_without_yes(self):
        keycloak = FakeKeycloak(*OTHERS, "amber.badger")
        self.assertIn("Would make 199", self.run_main(keycloak))
        self.assertIn("Would remove 1 ", self.run_main(keycloak, "--remove"))
        self.assertEqual(set(keycloak.users), {*OTHERS, "amber.badger"})

    def test_makes_them_all_with_the_password(self):
        keycloak = FakeKeycloak(*OTHERS)
        self.assertIn("Made 200", self.run_main(keycloak, "--yes"))
        self.assertEqual(len(keycloak.users), 200 + len(OTHERS))
        self.assertEqual(set(keycloak.passwords.values()), {"a long one"})

    def test_running_it_again_leaves_them_alone(self):
        keycloak = FakeKeycloak(*OTHERS)
        self.run_main(keycloak, "--yes")
        self.assertIn("Left 200 as they were", self.run_main(keycloak, "--yes", password="another one"))
        self.assertEqual(set(keycloak.passwords.values()), {"a long one"})

    def test_removes_only_the_study_accounts(self):
        keycloak = FakeKeycloak(*OTHERS)
        self.run_main(keycloak, "--yes")
        self.assertIn("Removed 200", self.run_main(keycloak, "--remove", "--yes"))
        self.assertEqual(set(keycloak.users), set(OTHERS))

    def test_turns_down_a_short_password_before_making_any(self):
        keycloak = FakeKeycloak()
        with self.assertRaises(SystemExit):
            self.run_main(keycloak, "--yes", password="short")
        self.assertEqual(keycloak.users, {})

    def test_matches_usernames_whatever_their_case(self):
        missing, existing = split_by_existing(study_people(), [{"id": "1", "username": "Amber.Badger"}])
        self.assertEqual((len(missing), len(existing)), (199, 1))


if __name__ == "__main__":
    unittest.main()
