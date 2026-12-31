# Product

Bloody Rich Text is for developers embedding a customizable rich text editor in an existing application. See the [requirements](../requirements.md) for the intended platforms and distribution.

## Cross-platform acceptance checks

- Save a document with a heading, bold text, and a link on desktop. Load it on mobile and verify the heading level, emphasis, and link destination.
- Edit the bold text on mobile. Save and reopen on desktop and web. Verify the edit and all surrounding formatting.
- Repeat with the first edit on mobile and a smaller set of controls. Saving an unrelated change must preserve formatting that the current toolbar cannot apply.

The first set of formatting features and the customization API remain open. The examples above describe the behavior to aim for.
