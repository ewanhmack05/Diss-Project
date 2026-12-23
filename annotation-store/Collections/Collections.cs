using System.Text.Json.Serialization;
using AnnotationStore.Annotations;
using AnnotationStore.CellCounts;
using AnnotationStore.Conflicts;

namespace AnnotationStore.Collections;

// A user's workspace for one slide - every Annotation, CellCount, and
// ImageAdjustments row belongs to exactly one of these via its own
// CollectionId, so this holds them by real relationship rather than a
// duplicated blob (no Annotations/CellCount/ImageAdjustments string fields
// here - those would just be a second, driftable copy of what those tables
// already own). Auto-created per (SlideId, UserId) the first time a user
// opens a slide - see POST /collections/ensure - not something set up by
// hand first. Who else can see or change it is in Members - see
// CollectionMember.
public class Collections
{
    public Guid CollectionId { get; set; }
    public string SlideId { get; set; } = "";
    public string CollectionName { get; set; } = "";
    public DateTimeOffset Created { get; set; }
    // The owner's Keycloak id. They're also in Members, as Owner - for a
    // session, that's the host.
    public string UserId { get; set; } = "";
    public CollectionKind Kind { get; set; }
    // Sessions only - once ended it's read-only for everyone and its links
    // stop working, but it's kept so people can look back at it.
    public DateTimeOffset? Ended { get; set; }
    // Personal only - the owner letting anyone signed in look at it,
    // read-only. Off until they turn it on. See CollectionAccess.
    public bool Shared { get; set; }
    // Sessions only - how many editors an edit link lets in before anyone
    // else joins view only, set by whoever started it (the viewer's
    // maxEditors option). The host can still make more. See SessionSize.
    public int MaxEditors { get; set; } = SessionSize.DefaultMaxEditors;
    // Sessions only - what happens when two people change the same thing,
    // set by whoever started it (the viewer's editPolicy option). Personal
    // collections are one person, so they stay LastWriteWins.
    public EditPolicy EditPolicy { get; set; } = EditPolicy.LastWriteWins;
    // Sessions only - the host can see what everyone in it has viewed. Set when
    // it starts and never after, as people are told before they join.
    public bool HostSeesViewed { get; set; }

    // Set when it's deleted - it's hidden rather than removed, so its owner
    // can bring it back with everything in it. Who deleted it, and when, is
    // in the history. Never sent or taken over JSON.
    [JsonIgnore] public DateTimeOffset? Deleted { get; set; }

    public List<CollectionMember> Members { get; set; } = [];
    public List<CollectionInvite> Invites { get; set; } = [];

    // Only populated where the query actually asks for it (GET /collections
    // eager-loads these; POST /collections, /collections/ensure, and PUT
    // don't, so they come back empty there even for a collection that
    // already has real rows - those endpoints only ever need the collection
    // itself, not a hydrated read of its contents).
    public List<Annotation> Annotations { get; set; } = [];
    public List<AnnotationGroup> Groups { get; set; } = [];
    public List<CellCount> CellCounts { get; set; } = [];
    public List<ImageAdjustments.ImageAdjustments> ImageAdjustments { get; set; } = [];
}
