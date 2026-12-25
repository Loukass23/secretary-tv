# Secretary's language

Secretary is in English and French. **In progress:** only the Settings screen, without the SmartThings and Accounts
categories, the YouTube screens and the menu of a title (a long OK) have their French texts so far.

## Which one

Settings › Appearance › Language, kept for each profile:

- **Français** and **English** are what they say.
- **Automatic** is the language the family manager has for the profile (`docs/manager.md`, "Home screen"), else the TV's.
  Until every screen has its French texts it stays English (`AUTOMATIC_FRENCH` in `catalog-kit/src/lib/language.ts`), so
  that no French profile's Secretary turns half French by itself.

Titles and stories are not Secretary's: they come in the language of the profile's addons. The languages of sound and
subtitles are settings of their own.

## Writing a text

```ts
tr("Continue watching")
tr("Playing from {time}", { time })
trn(found.length, "{n} result", "{n} results")
```

- **The English text is the key.** A text without its French shows in English.
- **Call `tr` while drawing**, never for a constant of a module: the language can change under it. A table keeps its English
  words, and the screen that draws them calls `tr(item.label)`. So do the ready groups of YouTube's channels (`channel-lists.ts`).
- A component whose texts must change at once calls `useLanguage()`; a `useMemo` that holds texts has it in its list.
- `"None [size]"` is the word "None" with a French of its own, for a word that needs two.
- Never compare a text with what is shown: compare the setting or the state behind it.
- Dates and numbers take `localeTag()`.

The French goes in `tv-kit/src/texts/fr.ts`, a chunk read only when it is spoken. `launcher/test/french.test.ts` reads the
code and fails when a text lacks its French, or a French text is used nowhere. When a screen's words come from a table, add
the table to `fromTables` there.

`launcher/src/language.ts` reads the choice before the first frame, then at each change of the setting, the profile or what
the manager says. If the texts cannot be read, the page keeps the language it has.

The phone app (`docs/phone.md`) is French throughout and has texts of its own (`packages/phone/src/app/fr.ts`,
`packages/phone/test/look.test.ts`). It follows what was picked on the phone, else the family manager, else the phone.
