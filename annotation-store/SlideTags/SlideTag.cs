namespace AnnotationStore.SlideTags;

// One tag on one slide - "patient 12", "H&E", "x40". Tags are how the
// gallery groups slides: a slide has any number, and the gallery's Filter
// sheet narrows to slides with any of the ones picked. Anyone signed in can
// see and change every one; the history says who did what, and anything
// can be put back. Slides are files on the tiler, so a tag only names one.
// A row per slide per tag, so tagging and untagging are history entries
// like any other row.
public class SlideTag
{
    public Guid Id { get; set; }
    public string SlideId { get; set; } = "";
    // One spelling across every slide - see SlideTagEndpoints.SpellingAsync.
    public string Tag { get; set; } = "";
    public string AddedById { get; set; } = "";
    public string AddedByName { get; set; } = "";
    public DateTimeOffset Added { get; set; }
}
