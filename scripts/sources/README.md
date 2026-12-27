# Creative Mode source notes

Release snapshot 2026-12-18. Running a web build or using either Python package needs no network request for aircraft or publication data. This directory is for updating the tables. See [IAEA attribution](https://github.com/muratataturo/IAEA/blob/v1.1.0/iaea/creative/data/SOURCES.md) for the individual licenses, modifications and research methods. Source code in this directory is MIT. The separately attributed data keep their original terms.

## Reuse the exact snapshot

The machine-readable, editable JSON tables in the installed creative/data directory are the input to the apps. Data are not scraped at build time. Each source is keyed separately. The tools deliberately do not join similar names. For a static release use those files, not a fresh crawl. The Wikipedia and Crossref indexes are live, and releases from their respective sites change over time.

## Refresh in a separate checkout

Use Python 3.11 or later, requests, openpyxl, PyYAML and mwparserfromhell. Set SRC to this directory's absolute path and INPUT to a fresh working directory outside the checkout. Keep this layout in the release archives if editing data. The two bundled inputs are the unmodified HAW workbook and selected, unmodified OpenAP data files including their license.

| Source | Location | SHA-256 of the input file used |
|---|---|---|
| FAA ACD | [October 2024 download](https://www.faa.gov/airports/engineering/aircraft_char_database/aircraft_data) saved as faa.xlsx | 3e68848b6bb99f9700e25d33c080b993a80dc962d581a391f89aee94b6c8fcb3 |
| FAST | [Jet and propeller workbook](https://raw.githubusercontent.com/ideas-um/FAST/482e77b921d616d00d9cdb5c0c673d55f511c52b/%2BDatabasePkg/EAP_Databases_Offline.xlsx) saved as fast.xlsx | 3f31aadde6b71dab9c8a41b46d9b9707aceb9f2f4e35c02b9b5436b7f02eeaa4 |
| HAW Hamburg | [Sebastian Hirsch, 2022](https://www.fzt.haw-hamburg.de/pers/Scholz/arbeiten/DataHirsch/Aircraft_Database.xlsx) saved as Hirsch-2022.xlsx, copy as haw.xlsx | 9ce0d31a459e43bbbcca4b87d4135ceba1f7733637b4a3c082019470eeb3ff5d |
| OpenAP | [data/aircraft and data/dragpolar YAML plus data/LICENSE](https://github.com/junzis/openap/tree/a19a1cd559aa51c2ff385a71ee1884a53d866a33/openap/data) in OpenAP-data.zip | 6b17ab5000bbedd62ae38c8502c76483212a0fcf2551b868240f393be3c0686b |

Run the following after placing faa.xlsx and fast.xlsx under INPUT.

```sh
cd "$INPUT"
cp "$SRC/Hirsch-2022.xlsx" haw.xlsx
python "$SRC/wikimedia.py"
python "$SRC/normalize.py" "$INPUT"
python "$SRC/literature.py" "$INPUT/crossref"
```

The English Wikipedia reader walks the main namespace transclusions of Template:Aircraft specs using the Action API. It stores the page ID, pinned revision, available Japanese label, short classification hints and selected template parameters. Requests are serialized, rate limited and cached in Aircraft_specs. Numbered suffixes distinguish multiple specification blocks within the same page. A historical supplemental cache in rotors/REV.json can provide the rotor fields of the same revision. These fields are now collected in the first pass. The first snapshot used 254 main batches. Raw text and unparsed articles are not distributed.

The Crossref importer makes 35 cached title queries, each selecting up to 200 journal or proceedings records with a publication date since 2024. It removes duplicates and filters by title. A record is a search lead. It is not evidence that the underlying aircraft has been reproduced, and the title classifier does not infer dimensions. On a refresh change AS_OF deliberately and review the findings. Avoid invalidating the cache unless the query or snapshot changes.

## Checks

Inspect each change before adopting an updated dataset. The normalizer filters numeric formats and values, checks simple consistency rules and converts selected fields to SI. Real sources contain missing, partially converted, incompatible and sometimes erroneous figures. Conversion does not resolve all contradictions. Source level coverage is independent of the assumed values in a design. Test the snapshot, rebuild both clients and reconcile the expected counts and study references.

- The current catalog overlays 13 manufacturer configurations from `creative/data/multirotors.json` on the historical world table. See [definitions and references](../../examples/rotor/). Use `catalog(archived=True)` and `design(key, archived=True)` for v1.8 numerical snapshots.
- The 12,242 aircraft records comprise 11,286 Wikipedia, 468 FAST, 388 FAA, 63 HAW and 37 OpenAP entries. Variants, unbuilt projects and cross-source duplicates are included.
- 3,904 records contain span, wing area, mass and an explicit cruise speed or Mach number. 5,085 have a wing or effective disk and a mass, 2,612 have geometry only in the coverage classification and 641 have partial coverage.
- There are 18 source-linked research exercises and 28 original templates. These are separate from the 1,304 selected publication records. Research examples can share a paper.
- The IAEA checkout is the canonical copy. Run `python scripts/sync_creative.py ../AircraftPlot` to refresh a sibling checkout, then run it with `--check` to compare. The host renderers, legacy apps and their data are independent.
