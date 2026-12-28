// Changelog der Aperion App.
//
// So pflegst du ihn: Vor jedem Release oben in der Liste einen neuen Eintrag einfügen.
// Neueste Version zuerst. `date` im Format JJJJ-MM-TT. `body` ist Markdown:
// Überschriften mit "## ..." und Listenpunkte mit "- ...". Die Texte sind englisch.

export type ChangelogItem = {
	version: string
	date: string
	body: string
}

export const CHANGELOG: ChangelogItem[] = [
	{
		version: '1.2.1',
		date: '2026-12-28',
		body: `## New
- Set memory and Java options per instance

## Fixed
- Automatic updates for the Linux .deb package`,
	},
	{
		version: '1.2.0',
		date: '2026-12-25',
		body: `## New
- Cosmetics tab with animated 3D previews on your skin
- Redeem codes directly in the launcher
- Choose cosmetics for all instances or per instance
- Equipped cosmetics are shown in the skin preview`,
	},
	{
		version: '1.1.17',
		date: '2026-11-21',
		body: `## New
- Bug fixes`,
	},
	{
		version: '1.1.15',
		date: '2026-11-18',
		body: `## New
- Aperion Ingame Official Release`,
	},
	{
		version: '1.1.13',
		date: '2026-11-16',
		body: `## New
- Ingame Client`,
	},
	{
		version: '1.1.7',
		date: '2026-10-24',
		body: `## New
- Bud fixes`,
	},
	{
		version: '1.1.6',
		date: '2026-10-18',
		body: `## New
- Color Themes
- Improved:
- Improved:`,
	},
	{
		version: '1.1.5',
		date: '2026-10-17',
		body: `## New
- Changelog button

## Improved
- No more ads, no analytics data sent to third parties
- Player heads generated locally`,
	},
]
