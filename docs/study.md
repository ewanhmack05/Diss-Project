# The feedback study

How to run the demo that goes with the questionnaire. People open a start page, get a
made-up name, try a shared session, then answer an anonymous questionnaire on Microsoft
Forms.

Everything here has to match what was approved, which is the application and the
information sheet rather than this page. The parts the site has to keep to:

| Approved | What does it |
| --- | --- |
| Test accounts with made-up names | `scripts/study_accounts.py` |
| Nobody knows who took part | The start page gives out names itself, at random. Nobody's sent one |
| Answers can't be matched to what someone did | The questionnaire's on Microsoft Forms, never sees the test name, and the page asks people to leave it out |
| Access limited to approved networks | **Not on during the demo**, agreed with my tutor. The information sheet still says it is, so that has to change before anyone takes part |
| Demo data wiped at the end | By hand, see [After](#after) |

## The switch

`VITE_STUDY_PASSWORD` turns the whole study on. It's read when the viewer's built, so it does
nothing until the viewer's deployed:

```powershell
$env:VITE_STUDY_PASSWORD = "<the accounts' password>"
python infra/deploy.py --viewer
```

And off again:

```powershell
$env:VITE_STUDY_PASSWORD = ""
python infra/deploy.py --viewer
```

It only replaces the viewer, and says if the study's on or off in what it's building. It needs
what [infra/README.md](../infra/README.md#deploying) lists, except Docker and the slides.

**Every deploy decides again.** One from a terminal without it set turns the study off. Deploying
from GitHub, once that's set up, reads a variable of the same name from the production
environment there instead.

| | On | Off |
| --- | --- | --- |
| Invite links, signed out | The start page, with a test name and this password | Join as a guest, as usual |
| How many can edit a new session | 50, the most it can be | 6 |

The host can still pick another number when starting a session. Sessions already going keep theirs.

Not part of it: making and removing the accounts, wiping what people made, and
[keeping the services running](#keeping-the-services-running). Those stay by hand.

## The start page

People get the session's ordinary invite link, `/?invite=<code>`. While the study's on, opening
one signed out goes to the start page ([src/start](../image-viewer/src/start/StartPage.tsx)),
which gives them a test name and the password, and a button into the session.

- The password it shows is `VITE_STUDY_PASSWORD`, so changing it means deploying again
- **Anyone who opens the site can find the password**, as it's built into the page. It only gets
  them a test account, but don't use it for anything else
- It picks one of 200 names and keeps it in that browser. With 40 people a few will get
  the same one, which works: they're two connections under one name. **Give me a different
  name** swaps it
- The button goes straight to signing in with the username filled in. Nobody can join as a
  guest while the study's on
- Without a code it says the link's incomplete, and still points to the questionnaire

The names are in `image-viewer/src/start/testNames.json`, which the page and the script both
read. Changing them after the accounts are made means making them again.

## Before

1. Change what the information sheet says about approved network addresses, as that limit isn't on
2. Pick a password of at least 8 characters, and make the accounts. The admin password is the one
   in [infra/README.md](../infra/README.md#deploying), and it asks for the one you picked:

   ```powershell
   $env:KEYCLOAK_ADMIN_PASSWORD = "<admin password>"
   python scripts/study_accounts.py --keycloak https://<keycloak address>/auth
   python scripts/study_accounts.py --keycloak https://<keycloak address>/auth --yes
   ```

   The first only says what it would do
3. [Turn it on](#the-switch) with the same password. The accounts have to be there first, or people
   get a name that won't sign in. The page doesn't check the password's right, so try it

## Keeping the services running

Off for now. tiler, annotation-store and messaging stop when nobody's using them, so the first
person after a quiet spell waits 20 to 50 seconds. To keep one of each running, the day before:

```powershell
foreach ($s in "tiler", "annotation-store", "messaging") { az containerapp update -g rg-uni-project-emk -n "diss-$s" --min-replicas 1 -o none }
```

The same with `--min-replicas 0` puts them back, and so does
`infra/deploy.py` without `--viewer`. They cost money while
they're kept running.

## On the first day

1. Start a session. Its invite section says how many can edit, which should be 50
2. Draw a few labelled shapes, so there's something to change that isn't theirs
3. Make an invite link that lets people edit, for 7 days, which is the longest one lasts
4. Send people that link as it is, with the information sheet, and the questionnaire's own link
   for anyone who skips the demo
5. Go through it once in a private window

Shapes only show on the slide while Annotations or Collections is open, which the start page tells
people. Be in the session when you can, as someone on their own never sees another person's change.
If simulated people are used to keep it busy, say so in that message.

## After

1. [Turn it off](#the-switch)
2. Remove the accounts with `study_accounts.py --remove --yes`, and the same `--keycloak`
3. If the services were kept running, put them back
4. Wipe what they made. Removing an account doesn't: shapes, history and messages all stay
   under the test name. Take the hosted copy down, databases included. Azure keeps
   database backups for 7 days after a change
