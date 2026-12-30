# Ethics

What would have to be answered before this system holds real data or is tried with
real people. None of it is being done for this project. It's left as future work, so
this is what the write up can point at, and what's true of the system today.

These are open questions. Nobody has been asked yet, and I haven't checked them against
NHS or data protection rules, so nothing here says what the rules require.

## Where it stands today

Nobody's been recruited to try it, and every slide is one published for anyone to use. The
four from OpenSlide have no patient's name in their details file (`Slidedat.ini`). I haven't
found anything that says how they were de-identified, only that they're free to use. Being
fine with public slides doesn't make the system ready for private ones.

| What            | What's used now                                                                    |
| --------------- | ---------------------------------------------------------------------------------- |
| Slides          | Public ones only: [OpenSlide's test data](../tiler/README.md#data), two sets of mouse liver sections, and a [200-slide set from TCIA](#the-tcia-slides) for trying the gallery |
| Accounts        | Made up people on `example.test` addresses, in the [Keycloak realm](../auth/realm). On Azure, accounts are made by hand and nobody can sign themselves up |
| Playback videos | Made up people. Labels are made up and the dots don't mark real cells              |
| Evaluation      | Simulated, every number in [evaluation.md](evaluation.md)                          |
| Where it runs   | Locally, and on Azure in UK South with OpenSlide's slides and the mouse liver - see [azure.md](azure.md) |

It being on Azure changes one thing: it's a site on the internet now, not one machine. What
people make there is kept until it's deleted, and the [history](#keeping-history) after
that. It's for the demo and the evaluation. No real case should go on it before everything
in [the list at the end](#before-any-real-data) is settled.

### The TCIA slides

The gallery was tried on 200 slides from TCIA's
[Hungarian-Colorectal-Screening](https://www.cancerimagingarchive.net/collection/hungarian-colorectal-screening/)
set (CC BY 4.0). They're from real patients, published with ids in place of names. They
aren't in the repo or on Azure. The set comes with details like patient id and diagnosis
too, which aren't used here. If they ever are, [grouping slides by
patient](todo.md#13-grouping-slides-in-the-gallery---tags-built) would put those facts next
to each slide, which makes someone easier to recognise even with no name.

## Ethical approval

Is NHS ethical approval needed? It should be asked early, as it takes a long time. There
are two separate questions in it:

- **Real data** - slides from real patients, and what people write about them
- **Real people** - anyone taking part in a study of the system, like a lab analyst
  trying it out

Testing with people depends on the answer, which is why the evaluation stays simulated.
It measures what the software does, and can't say how often conflicts happen in real
work or whether people find the tools any good.

Using work's data or a lab analyst's time are also open, in
[section 10 of the todo](todo.md#10-questions-to-ask-supervisor--work).

To my knowledge, NHS ethical approval shouldn't be needed, as the slide is fully anonymous by the time I get access to it.
Slide being used at the moment states `	Free to use and distribute, with or without modification` (https://openslide.cs.cmu.edu/download/openslide-testdata/Mirax/)

## What could be personal data

Today's test data is harmless, but the system would keep all of this for real.

| What                | Where it's kept                                                  | Why it matters                                                                     |
| ------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| The slide           | `tiler/data`                                                     | Slide files can have a scanned label with them, and the filename is the slide's id |
| Labels and notes    | Annotations and counts, and the history log                      | Free text. Someone can type a patient's details and nothing would stop them        |
| Messages            | messaging's database                                             | Free text as well, and it's normal to talk about a case in a message               |
| Sent copies         | Attachments on a message                                         | See [sent copies](#sent-copies)                                                    |
| People's names      | `CreatedByName`, `DisplayName`, `history.ChangeSets`, `FromName` | Copied in when the row's written, and changed if they change it (see `KnownNames`) |
| Who did what, when  | `history.ChangeSets`                                             | A record of a person's work. It could be read as a measure of them                 |
| What someone viewed | `ViewedAreas`                                                    | Which parts of each slide, or each slice of a z-stack, a person had on screen, and when they started. A record of how they work, not just what they changed. The host of a session sees it if they started it that way, and people are told before they join |
| Guests' typed names | The hub's memory only                                            | See [guests' names](#guests-names)                                                 |

Two things about slides would need sorting out before a real one goes in. The tiler
never asks OpenSlide for a slide's label image, so the viewer can't show it, but it's
still in the file. And `SlideCatalog` uses the filename as the id, which then goes into
URLs and saved rows, so a filename with a case number in it would spread everywhere. Real
slides would have to be de-identified and renamed first.

Who did what is the one that's easy to miss. History exists so people can see who
changed what, which is the point of the project, but anyone using it for real should be
told it's there and what it's for.

## Sent copies

Sending copies the rows into the message, so what's sent still works when the original
changes. A whole collection isn't copied: it's a point in the collection's history that
whoever it's to can open, whatever's done to it after. See [messaging.md](messaging.md#decisions). That's a deliberate
choice, and it has a cost:

- A sent copy outlives losing access to the original. Someone taken off a collection
  still has what they were sent
- Deleting the original doesn't touch the copy. Deleting a whole collection doesn't
  stop a version of it that was sent being opened
- Deleting the conversation deletes the copies in it, but a sent version stays in
  annotation-store with the rest of the history
- Notes and shapes may describe patient slides, so this could be patient data sitting
  outside the collection that was meant to control who sees it

It's fine on test data. Real data would need either a way to pull a copy back, or an
agreement that sending something is the same as sharing it for good.

## Where people are looking, live

In a session, everyone's viewer sends where they're looking as they move: the part of the
slide on their screen, which slice they're on, and in 3D where their camera is and what
it's pointed at. Everyone else in the session gets it, with the person's name on it.

- **Guests are included.** They can't change anything, but their box and their camera show
  to everyone under the name they typed, and they see everyone else's
- **It isn't saved.** It's in the hub's memory while they're connected and gone when they
  leave. [What someone viewed](#what-could-be-personal-data) is separate, and that is saved
- **Turning a box off only hides it for you.** Nobody can stop sending their own
- **It says more than it looks like.** Where someone lingers, and how fast they move, says
  something about how they work. For a student in front of a class, that could matter

It's what makes Follow and Present work, so it can't just go. For real use I'd tell people
before they join, guests as well, and think about a way to stop sending your own.

## Guests' names

Guests type a name to join a session, and it could be a real one. The rule is that it's
never saved anywhere on the server. It sits in the hub's memory while they're connected
and goes to the others in the room, and that's it. See [guests.md](guests.md).

- It isn't in the token, and annotation-store never sees it
- Guests are view only and can't write a row, so nothing can carry it into one
- Logs have the guest id only, so that's already done, and messaging turns guests away
  with a 401

Saving these names would need ethical approval, which is why they aren't saved. What
the rule can't cover is the screen: other people in the session see the name, and can
write it down or screenshot it.

## Who's looking at what

The Users tab shows everyone signed in which slide each other person has open and
whether they're in a session, whether or not the two have ever worked together. That's
what lets you find someone and ask to join them, and it's never saved: it's in the hub's
memory while they're connected. Knowing a session's id doesn't let anyone in, the store
still decides that. But on a real system it says what somebody's working on, and when, to
people with no reason to know. It'd need either showing only to people you share a
session with, or telling everyone it's there. Guests don't see it.

It also shows when everyone else was last online, and that part is saved. Keycloak
keeps each sign-in, sign-out and token renewal for 90 days, with the IP address it came
from. The viewer renews every 15 minutes or so while it's open, so together they're a
record of when somebody was working. The hub only reads the time of the newest one, and
other people only see that. On a real system it'd need the same choice as above, and
telling people it's kept.

## Keeping history

There's no purge rule. Nothing's purged, so the log grows forever, and deleting
something doesn't get rid of it: the row goes from the live table, but its delete entry
holds all of it, notes and shapes included, so it can be put back.

That's what version control needs and it's the opposite of what privacy wants. A rule
has to settle:

- **How long entries are kept**, for a slide still being worked on and one that's finished
- **What a purge leaves behind.** Rollback
  [only goes backwards](breakdown/version-control.md#putting-a-whole-collection-back),
  from what's there now or a later snapshot, so entries older than the cut can go without
  breaking anything newer. Snapshots older than it have to go with them, as they hold
  notes and labels too. Nothing before the cut can be put back after that. That's how I'd
  try it first, but it's not built or tested
- **Whether some of it has to be kept.** If this were used on real cases, a record of who
  changed what might be required rather than optional. That's a question for whoever
  approves it, and it could pull against everything above

Some areas, especially in pathology require data to be kept for up to 30 years (the Royal College of Pathologists' [G031](https://www.rcpath.org/static/049ea966-df5c-4a9f-9353ba24a69bb808/bd7ed2ba-8e77-4a2d-8c3ae7e74f3aaaa0/g031-The-retention-and-storage-of-pathological-records-and-specimens.pdf), October 2025: 30 years for tissue blocks and lab records that are part of the patient's record, at least 8 for slides and digital images used for diagnosis). This is mostly slides and tissue samples, but data around these may also have to follow the same rules - not 100% sure

## Who was in a session

Joining, leaving, being removed, a role changing and links being made or stopped are in
the history, with the name and user id of who it was and who did it. It's kept for good
like the rest, and anyone who can read the collection can read it, guests included. So
leaving a session doesn't take you out of its history.

A link's code is never in it - that's the only secret there is - and guests joining
isn't either, as their names aren't saved anywhere.

## Retention

The log keeps user ids and names indefinitely, and so do the rows themselves. Turning
someone's account off - which is what the app does, from the User panel or
`scripts/teardown_users.py` - doesn't change any of it: their rows, history and messages
stay under the last name they used, and they're shown as deactivated. Deleting the
account from Keycloak instead leaves the same rows behind, with nobody to mark them, so
accounts are turned off rather than deleted.

Messages have no time limit either:

| Kind         | Kept until                                                        |
| ------------ | ----------------------------------------------------------------- |
| One to one   | Both people have deleted it. One deleting only hides it from them |
| Session chat | The session's owner deletes it                                    |

So a rule needs a period for messages, and a way to take a person out when they ask or
leave. Blanking the names would be a start, but the rows would still have the user id,
which points at them for as long as Keycloak has them. How long the periods are would
come from whoever approves it.

## Label and notes history

Labels and notes are merged live with Yjs, and everyone saves only what they typed
themselves. So the history says who changed a note, from what to what, which matters if
notes are part of the record. It's one entry per edit form, however many times that
saved, and not what was typed and taken out again in between.

Who typed what is the viewer's word for it, the same as a label typed alone: the store
knows who saved, not who was at the keyboard. Typing left by someone whose connection
dropped is saved by whoever still has the form open, under their name.

It's free text in the log, so it comes under the same purge and retention rules.

## Before any real data

In the order I'd do them:

1. Ask whether approval is needed, and get it if so
2. Agree where real slides come from, and de-identify and rename them first
3. Set the purge and retention rules, and build them
4. Decide what happens to sent copies when someone loses access
5. Add a way to take someone out of the names and messages
6. Tell people what's recorded about them, and for what
7. Work through what's left of "Before anything is public" in [azure.md](azure.md).
   Signing yourself up is already off there. The realm for local use still allows it
8. Tell people their view is shared live in a session, and decide if they can stop it

## Cell detection

A [proof of concept](todo.md#9-proofs-of-concept) ran a cell detection model on the slides.
It isn't in the viewer. If it ever were, with real slides:

- The model ran on my own machine, so slides would be leaving the hosted system for it
- What it marks looks like a finding. It'd have to be plain that a model drew it, which one,
  and that nobody's checked it. It isn't a medical device and hasn't been tested as one
