"""Makes the accounts people sign in with for the feedback study, one for each
made up name the viewer's start page can give out - see docs/study.md.

They all have the same password, which the start page shows. It's asked for, or read
from STUDY_PASSWORD. An account that's already there is left as it is,
password too, so it's safe to run again. --remove takes them out of Keycloak
for good, but what they made stays. No other account is ever touched.

Without --yes it only says what it would do. Needs Keycloak (auth/). Standard
library only.

    python scripts/study_accounts.py                  # what it would make
    python scripts/study_accounts.py --yes            # make them
    python scripts/study_accounts.py --remove --yes   # remove them for good
"""
import argparse
import getpass
import json
import os
from itertools import batched
from pathlib import Path

from keycloak_admin import (
    add_admin_args,
    admin_token,
    create_user,
    delete_user,
    list_users,
)
from simulate_session import keycloak_user

# The start page reads the same file.
NAMES = Path(__file__).parent.parent / "image-viewer" / "src" / "start" / "testNames.json"
SHORTEST_PASSWORD = 8
# Keycloak's admin token only lasts a minute, and making an account takes up to
# a second on a small server.
PER_TOKEN = 20


def study_people(names=NAMES):
    parts = json.loads(Path(names).read_text(encoding="utf-8"))
    return [{"username": f"{first}.{last}".lower(), "firstName": first, "lastName": last}
            for first in parts["first"] for last in parts["last"]]


def account(person, password):
    return {**keycloak_user(person), "credentials": [{"type": "password", "value": password, "temporary": False}]}


def split_by_existing(people, users):
    """(people without an account yet, users who are one of them)"""
    ours = {person["username"] for person in people}
    existing = [user for user in users if user["username"].lower() in ours]
    taken = {user["username"].lower() for user in existing}
    return [person for person in people if person["username"] not in taken], existing


def in_batches(items, sign_in, change, said):
    """Does change(token, item) to each, signing in again for every batch.
    Returns how many it was true for."""
    done = seen = 0
    for batch in batched(items, PER_TOKEN):
        token = sign_in()
        done += sum(change(token, item) for item in batch)
        seen += len(batch)
        print(f"  {seen} of {len(items)} {said}")
    return done


def study_password():
    password = os.environ.get("STUDY_PASSWORD") or getpass.getpass("Password for the study accounts: ")
    if len(password) < SHORTEST_PASSWORD:
        raise SystemExit(f"The password has to be at least {SHORTEST_PASSWORD} characters")
    return password


def parse_args():
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--yes", action="store_true", help="actually do it - without it, only says what it would do")
    parser.add_argument("--remove", action="store_true", help="remove the study's accounts for good, instead of making them")
    parser.add_argument("--keycloak", default="http://localhost:8080/auth", help="Keycloak URL (default: %(default)s)")
    parser.add_argument("--realm", default="diss", help="Keycloak realm (default: %(default)s)")
    add_admin_args(parser)
    return parser.parse_args()


def main():
    args = parse_args()

    def sign_in():
        return admin_token(args.keycloak, args.admin_user, args.admin_password)

    people = study_people()
    missing, existing = split_by_existing(people, list_users(args.keycloak, args.realm, sign_in()))
    print(f"{len(people)} study accounts, {len(existing)} of them in Keycloak at {args.keycloak}")

    if args.remove:
        if not args.yes:
            print(f"Would remove {len(existing)} for good. Add --yes to do it")
            return
        removed = in_batches(existing, sign_in, lambda token, user: delete_user(args.keycloak, args.realm, token, user["id"]), "removed")
        print(f"Removed {removed}")
        return

    if not args.yes:
        print(f"Would make {len(missing)}. Add --yes to do it")
        return
    if missing:
        password = study_password()
        made = in_batches(missing, sign_in, lambda token, person: create_user(args.keycloak, args.realm, token, account(person, password)), "made")
        print(f"Made {made}")
    if existing:
        print(f"Left {len(existing)} as they were. To change their password, --remove them and make them again")


if __name__ == "__main__":
    main()
