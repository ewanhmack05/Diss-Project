import type { ChoiceSpec } from "../../choicePreference";

// Compact: the list and the chat take turns. Expanded: both at once, the list
// beside the chat. Your own setting, from the user panel.
type MessagesView = "compact" | "expanded";

const MESSAGES_VIEW: ChoiceSpec<MessagesView> = { key: "messagesView", choices: ["compact", "expanded"], fallback: "compact" };

export { MESSAGES_VIEW };
export type { MessagesView };
