"""Tests for teardown_users.py's choices - who's disabled, enabled or
removed, who never is, and which sessions they're taken out of.

    python -m unittest discover -s scripts
"""
import sys
import unittest
from contextlib import redirect_stdout
from io import StringIO
from unittest.mock import patch

import teardown_users
from teardown_users import (
    PROTECTED,
    is_protected,
    their_collections,
    to_change,
    to_remove,
)


def user(username, **extra):
    return {"id": f"id-{username}", "username": username, **extra}


REALM = [
    user("alice"), user("bob"), user("carol"),
    user("service-account-realtime-hub", serviceAccountClientId="realtime-hub"),
    user("sim10"), user("sim2"), user("sim1"), user("dave"),
]


class Protected(unittest.TestCase):
    def test_the_three_test_accounts_are_never_removed(self):
        self.assertEqual(PROTECTED, ("alice", "bob", "carol"))
        removed = {u["username"] for u in to_remove(REALM)}
        self.assertFalse(removed & set(PROTECTED))

    def test_whatever_the_case_of_the_username(self):
        self.assertTrue(is_protected(user("Alice")))
        self.assertTrue(is_protected(user("BOB")))

    def test_service_accounts_are_never_removed(self):
        # realtime-hub signs in with one - removing it breaks the Users tab.
        self.assertTrue(is_protected(user("service-account-realtime-hub")))
        self.assertTrue(is_protected(user("anything", serviceAccountClientId="some-client")))

    def test_keep_protects_more_on_top(self):
        self.assertTrue(is_protected(user("dave"), keep=["Dave"]))
        self.assertNotIn("dave", [u["username"] for u in to_remove(REALM, keep=["dave"])])

    def test_keep_cant_unprotect_the_three(self):
        self.assertTrue(is_protected(user("alice"), keep=[]))


class ToRemove(unittest.TestCase):
    def test_everyone_else_goes_sim_users_first_in_number_order(self):
        self.assertEqual([u["username"] for u in to_remove(REALM)], ["sim1", "sim2", "sim10", "dave"])

    def test_sim_only_leaves_other_users_alone(self):
        self.assertEqual([u["username"] for u in to_remove(REALM, sim_only=True)], ["sim1", "sim2", "sim10"])

    def test_sim_only_means_exactly_sim_and_a_number(self):
        names = [u["username"] for u in to_remove([user("simon"), user("sim"), user("sim3x"), user("sim4")], sim_only=True)]
        self.assertEqual(names, ["sim4"])

    def test_nothing_to_remove_from_just_the_protected_ones(self):
        self.assertEqual(to_remove(REALM[:4]), [])


class ToChange(unittest.TestCase):
    # sim2 is off already, the rest are on.
    MIXED = (user("alice", enabled=False), user("sim1", enabled=True), user("sim2", enabled=False), user("dave"))

    def names(self, mode, **kw):
        return [u["username"] for u in to_change(self.MIXED, mode, **kw)]

    def test_disabling_skips_anyone_already_off(self):
        self.assertEqual(self.names("disable"), ["sim1", "dave"])

    def test_no_enabled_field_counts_as_on(self):
        self.assertIn("dave", self.names("disable"))

    def test_enabling_only_picks_those_who_are_off(self):
        self.assertEqual(self.names("enable"), ["sim2"])

    def test_deleting_takes_either(self):
        self.assertEqual(self.names("delete"), ["sim1", "sim2", "dave"])

    def test_the_protected_ones_are_never_changed_whatever_the_mode(self):
        # alice is off here, but still never picked to turn back on.
        for mode in ("disable", "enable", "delete"):
            self.assertNotIn("alice", self.names(mode))

    def test_keep_and_sim_only_apply_to_every_mode(self):
        self.assertEqual(self.names("disable", keep=["dave"]), ["sim1"])
        self.assertEqual(self.names("delete", sim_only=True), ["sim1", "sim2"])


class Deleting(unittest.TestCase):
    def test_someone_turned_off_is_turned_on_to_leave_their_sessions(self):
        did = []
        users = [{"id": "1", "username": "sim1", "enabled": False}, {"id": "2", "username": "sim2", "enabled": True}]
        with patch.multiple(
                teardown_users, admin_token=lambda *_: "admin", list_users=lambda *_: users,
                set_enabled=lambda _k, _r, _t, user_id, on: did.append((user_id, "on" if on else "off")),
                access_token=lambda _k, _r, username, _p: did.append((username, "signed in")),
                leave_everything=lambda *_: (1, []), delete_user=lambda _k, _r, _t, user_id: did.append((user_id, "deleted")) or True), \
                patch.object(sys, "argv", ["teardown_users.py", "--delete", "--yes"]), redirect_stdout(StringIO()):
            teardown_users.main()
        self.assertEqual([("1", "on"), ("sim1", "signed in"), ("1", "deleted"), ("sim2", "signed in"), ("2", "deleted")], did)


class TheirCollections(unittest.TestCase):
    def test_splits_sessions_they_joined_from_ones_they_own(self):
        me = "u-sim1"
        collections = [
            {"collectionId": "own", "members": [{"userId": me, "role": "owner"}]},
            {"collectionId": "joined", "members": [{"userId": "u-alice", "role": "owner"}, {"userId": me, "role": "viewer"}]},
            {"collectionId": "editing", "members": [{"userId": "u-bob", "role": "owner"}, {"userId": me, "role": "editor"}]},
            # Someone else's shared collection - listed, but they aren't in it.
            {"collectionId": "shared", "members": [{"userId": "u-carol", "role": "owner"}]},
        ]
        joined, owned = their_collections(collections, me)
        self.assertEqual([c["collectionId"] for c in joined], ["joined", "editing"])
        self.assertEqual([c["collectionId"] for c in owned], ["own"])


if __name__ == "__main__":
    unittest.main()
