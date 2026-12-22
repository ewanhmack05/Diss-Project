# Two pathologists, one annotation

The problem the whole project started from, to click through. Two people have the
same annotation open, and both change it.

Press **Load concurrent edit**, then save from both sides and watch the middle. Then
switch from **Baseline** to **CRDT** and do it again. Baseline loses one person's
change without telling them, and CRDT keeps both.

It's a sketch from 29 July 2026, before any of it was built. What the viewer does now
is in [version control](../breakdown/version-control.md#8-two-people-changing-the-same-thing).

[Two pathologists, one annotation](../../image-viewer/public/demos/two-pathologists.html "1180x1000")
