# Legal notes

This is an engineering summary of the copyright risks in Karaoki and what the code does about them. It is not legal advice. Have a lawyer who knows copyright and online services review the terms, the privacy policy and the copyright page before launch.

## Where the risk is

1. **Uploads.** Users upload their own files. Karaoki cannot tell whether they have the right to use them. Each upload needs a rights confirmation, files are private to the account, and nothing is shared publicly.
2. **Found songs.** The "Find free songs" feature copies a song from the Internet Archive into a user's private library. The Archive's license information is entered by whoever uploaded the item. It can be wrong, and the uploader may not own the rights.
3. **Derivatives.** Removing vocals and changing key or tempo make a derivative work. The result carries the same restrictions as the original.

## What the code does

- Only items whose license is one of CC BY, CC BY-SA, CC BY-NC, CC BY-NC-SA, CC0 or the public domain mark are searched. Licenses that forbid derivatives (ND) are excluded because separation changes the recording.
- The license is read again from the item's metadata on the server before anything is downloaded. Items that are dark, access restricted, not audio or video, or without a recognised license are refused.
- Downloads only come from archive.org hosts over HTTPS, with a size limit, a time limit and a limit on redirects.
- The user must confirm they will follow the license before each addition. The creator, license and source URL are stored on the song and shown with a short summary of what the license asks for.
- A song can only be added once per account.
- Songs stay in the user's private library. There is no public sharing, no public playback and no catalogue.
- Users can report a song from its page. Admins can remove reported songs.

## What the code cannot do

- It cannot verify that an uploader on the Internet Archive owned the rights. A mislabeled item is possible, and the removal process is the remedy.
- It cannot stop a user from sharing a downloaded file against its license.
- It does not detect copyrighted content in uploads.

## Open items for the operator

- Register a designated DMCA agent with the US Copyright Office and publish the contact details on the copyright page. The safe harbor for hosting user content depends on this and on a working notice and takedown process.
- Decide and publish a repeat infringer policy. The code can remove songs but does not ban accounts.
- Decide how long removed songs and reports are kept.
- Have the terms, privacy and copyright pages reviewed, including the wording about non-commercial licenses. Karaoki is free, but whether any use counts as "non-commercial" under a given license depends on the license and the facts.
- Review the position for your jurisdiction and your users' jurisdictions.
- Reconsider the rights confirmation and acknowledgement wording after legal review.

## Sheet music

Writing out a piece involves two rights, and both are checked on the server before anything is downloaded.

- **Composition.** MusicBrainz credits must show that every composer, writer and lyricist is traditional or died at least 71 years ago. Missing credits or dates mean refusal.
- **Recording.** The same Internet Archive license rules as "Find free songs" apply, and the item must name both the piece and its composer (or "traditional").

Limits of this check: MusicBrainz and the Archive are edited by the public and can be wrong. "Life plus 70 years" is not the rule everywhere, and a particular arrangement of a public domain piece can itself be protected. Have this reviewed for your jurisdiction.
