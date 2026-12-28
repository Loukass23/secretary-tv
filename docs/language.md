# Secretary's language

Secretary is in English and French. **In progress:** the home with its cards, menus and notices, the weather, the search, the
accounts and profiles, the moods, Settings, the YouTube screens, the title pages, the player, Watch together and the catalog's own
screens have their French texts. What the assistant says, understands and suggests does not yet (`docs/tv-improvements.md`,
session 5).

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
- `"None [size]"` is the word "None" with a French of its own, for a word that needs two. A word that comes from a table or
  from what is saved gets its use the same way: ``tr(`${w.label} [sky]`)`` is the forecast's "Clear", not the keyboard's.
- Never compare a text with what is shown: compare the setting or the state behind it.
- What the TV keeps stays English, or is no text at all, so that it follows the language: the forecast's words, a row's look
  (`<card>/My List`), a notice from the home (`"{name} left"` with its name), why a sign-in or a source failed (`failureLabel`
  says it), "Episode 5" where a catalog names none (`episodeName`), a source's size (`sizeLabel`).
- So does what leaves the TV: the tracks' names go to the phone in English, and it says them in its own language (`plain` in the
  player's menu); a party's room and the friends get `episodeCode`, not `episodeLabel`.
- Dates, hours and numbers take `localeTag()`; a rating is "★ 7,4" in French (`decimal`, in `catalog-kit/src/lib/say.ts`).
- A list's name is said only when it is ours (`rowName`, `sagaWords`): one that an addon, a collection or TMDB named stays as it is,
  even when it reads like one of our words.
- What a field is for (`useTyping`, the TV keyboard's `label`) stays English: only the phone shows it, in its own words.

The French goes in `tv-kit/src/texts/fr.ts`, a chunk read only when it is spoken. `launcher/test/french.test.ts` reads the
code and fails when a text lacks its French, or a French text is used nowhere. When a screen's words come from a table, add
the table to `fromTables` there.

It also fails on **words that reach the viewer without `tr`**. `launcher/test/visible-text.ts` reads each file as the compiler
does and tells words from keys, classes and the like by their look and their place. A table of a module may hold them, as long as
they have their French. Two lists there hold the rest: `NO_WORDS`, what only looks like a text (the TV's own names, searches), and
`GAPS`, the files that are still English with how many texts each has. No file is added to `GAPS`, and a number there only goes
down: the test asks for the new one. Only the assistant's files are left on it, until session 5.

The test cannot see that a table is drawn through `tr`. The workbench can: put Secretary in French there (Settings ›
Appearance), and look at the screen (`docs/design.md`).

`launcher/src/language.ts` reads the choice before the first frame, then at each change of the setting, the profile or what
the manager says. If the texts cannot be read, the page keeps the language it has.

The phone app (`docs/phone.md`) is French throughout and has texts of its own (`packages/phone/src/app/fr.ts`,
`packages/phone/test/look.test.ts`). It follows what was picked on the phone, else the family manager, else the phone.
