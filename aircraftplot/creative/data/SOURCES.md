# Creative Mode · data sources · 2026-12-18

The applications contain separately attributed numerical tables. The MIT software license applies to original code. Each table remains a distinct data file under the terms below. The converted data, editable source tables, conversion tools and their notices accompany the [IAEA source](https://github.com/muratataturo/IAEA/tree/v1.1.0/scripts/sources). Keep these notices with redistribution, including exported tables.

## world.json · Wikipedia contributors

The numeric entries and identifiers are adapted from English Wikipedia's [Aircraft specs](https://en.wikipedia.org/wiki/Template:Aircraft_specs) transclusions under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The converted table is available under the same terms. Each rev is the permanent revision ID at https://en.wikipedia.org/w/index.php?oldid=REV with its article history and contributors. The apps and CSVs link to those revisions. Japanese labels come from the linked article titles. Changes include numeric extraction, omission of ambiguous and outlying fields, SI conversion, normalization, variant separation, heuristic layout classification and independent illustrative scenarios. The records can include prototypes, historical designs, proposals and more than one entry per family. Wikipedia does not endorse these apps.

Version 1.3 corrects [LZ 13 Hansa](https://en.wikipedia.org/w/index.php?oldid=1388119681) to an airship, retaining the diameter and gas volume from the same revision. The [V-Liner](https://en.wikipedia.org/w/index.php?oldid=1321149642) entry retains the long overall length of the proposed advertising framework. Its filled template is a poor approximation of that open frame. Review markers on these data describe the model fit and available inputs only.

## Multirotor configuration updates · 2026-12-27

The 13 entries in `multirotors.json` are numerical configuration records compiled from the linked DJI product pages, the [propeller table](https://repair.dji.com/help/content?customId=01700006559&documentType=&lang=en&paperDocType=ARTICLE&re=US&spaceId=17) and [battery specifications](https://repair.dji.com/help/content?customId=01700006564&documentType=&lang=en&paperDocType=ARTICLE&re=US&spaceId=17). Each record identifies the product page, selected propeller, battery count, nameplate energy and applicable public hover time. T40 and FlyCart include separate manufacturer links about rotor layout. Mini 4 Pro and Flip use their mass upper bounds. Axes, not individual coaxial rotors, determine projected area. The numerical example preserves article locators in the original world table. See [calculation details](https://github.com/muratataturo/IAEA/tree/master/examples/rotor).

## Screening for inconsistent fields

An empty field is unknown, excluded or inapplicable. The `omitted` column flags selected checks with pipe-separated field/reason codes. The normalized tables do not retain every rejected value. The original source link allows review. Counts describe field availability and say nothing about measurement accuracy.

- `below_empty` omits takeoff or gross mass below empty mass. `above_mtow` omits gross mass greater than maximum takeoff mass.
- `above_max` omits cruise speed above maximum speed. `stall` rejects a stall speed above cruise or maximum speed.
- `aspect` omits wing area when the resulting aspect ratio falls outside a coarse import screen of 1–45. For delta, swept, blended and rotor types the lower bound is 0.35. Sail and solar examples allow up to 85. Some atypical real designs can therefore lose fields. This filter is separate from the cruise calculation's domain.
- `integer` and `range` flag unexpected fractions and field limits in the conversion script. `tilt` omits an ambiguous single disk in a twin-engine tilt design. Template defaults fill the missing input.
- These checks cannot resolve source errors or prove consistency across variants. Records are filtered for suitability. Some non-aircraft and out-of-scope articles using the aircraft template were excluded.

## openap.json · OpenAP

Based on the [aircraft and clean polar model data](https://github.com/junzis/openap/tree/a19a1cd559aa51c2ff385a71ee1884a53d866a33/openap/data) by Junzi Sun and OpenAP contributors, [OpenAP 2020](https://doi.org/10.3390/aerospace7080104) and [drag model documentation](https://openap.dev/drag_thrust.html). The numeric data in the upstream data directory have their own GNU GPL v3 license. The modified numerical table dated 2026-12-18 retains that license. No warranty. See GPL-3.0.txt and scripts/sources/OpenAP-data.zip for original data and notices. Each code maps to aircraft/{code}.yml. When polar is clean, use dragpolar/{code}.yml, otherwise use the drag block in the aircraft file. Selection, normalization and CAD classification have been modified. The scenario derives an equivalent e from k, reference span and area and holds it constant as geometry changes. These coefficients are model estimates.

## fast.json · University of Michigan

Copyright 2024, 2026 The Regents of the University of Michigan, The Integrated Design of Efficient Aerospace Systems Laboratory. Modified data from [FAST AEROBASE](https://www.gokcincinar.com/software/aerobase/) at [revision 482e77b](https://github.com/ideas-um/FAST/tree/482e77b921d616d00d9cdb5c0c673d55f511c52b/%2BDatabasePkg). Distributed under Apache License 2.0, see FAST-LICENSE.txt. Jet Aircraft (J) and Propeller Aircraft (P) worksheets, 1-based column index. Selected numeric fields and identifiers, normalized to SI. Blank configurations are retained as partial records. Taper is inferred from tip/root chords when available.

Acar, H., Arnson, M., Tsai, M. & Cinar, G. (2025). Historical Trends and Future Projections of Key Performance Parameters in Aircraft Design. Journal of Aircraft.

## faa.json · FAA

[FAA Aircraft Characteristics Database, October 2024](https://www.faa.gov/airports/engineering/aircraft_char_database). ACD_Data, 1-based worksheet row. Selected public planning facts converted to SI. Span with winglets is preferred. Associated model designations identify the planning reference. Approach speed is not used as cruise speed. No endorsement or operational use is implied.

## haw.json · HAW Hamburg

Copyright © 2022 Sebastian Hirsch. [The 50 Most Important Parameters of the 60 Most Used Passenger Aircraft](https://doi.org/10.7910/DVN/YAHODP). The separately distributed haw.json table is modified on 2026-12-18 under GNU GPL version 3, see GPL-3.0.txt. Sources include the [unmodified spreadsheet](https://www.fzt.haw-hamburg.de/pers/Scholz/arbeiten/DataHirsch/Aircraft_Database.xlsx), the (c) worksheet and the Full Table sheet. Column index is 1-based. Selected fields, SI conversion, omissions and scenario assignment are changes. There is no warranty of merchantability or fitness for a particular purpose. The independent conversion script and original workbook accompany the source release.

## papers.json · Crossref bibliography

A discovery index of public [Crossref bibliographic metadata](https://www.crossref.org/documentation/retrieve-metadata/rest-api/rest-api-metadata-license-information/) retrieved on 2026-12-18. Each row stores DOI, title, earliest indexed publication year, suggested layout, first author surname (or group) and outlet. Selection is a dated, incomplete sample of journal and proceedings records from 35 title queries covering 2024–2026. Records are deduplicated by DOI and normalized title. A heuristic title match suggests a starting layout. It can misclassify a subject. No abstracts, full texts, author profiles or paper-specific design data are imported by this search. A suggested template always starts with assumptions. Source-backed exercises are curated separately.

## Research and methods

studies.json provides a direct publication link and section or table for each exercise. Attributed values are separate from scenario overrides. All 3D surfaces and study narratives are original schematic interpretations. No full-text papers, aircraft manuals, illustrations or CAD assets are included.

- [US Standard Atmosphere 1976](https://ntrs.nasa.gov/citations/19770009539) for dry air. The design lab uses the first two layers to 20 km.
- [NASA Glenn drag polar](https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/induced-drag-coefficient/) and [Virginia Tech wing twist notes](https://archive.aoe.vt.edu/mason/Mason_f/C11TwistVLMandLLT.pdf) for the fixed-wing study.
- [NASA rotor figure of merit](https://rotorcraft.arc.nasa.gov/Publications/files/Johnson%20AIAA%20Aviation%20Forum%202019.pdf) and [Archimedes' principle](https://www.grc.nasa.gov/WWW/K-12/WindTunnel/Activities/buoy_Archimedes) for hover and buoyancy.
- [DOE hydrogen fuel comparison](https://www.energy.gov/sites/prod/files/2016/03/f30/fcto_fc_expo_2016_satyapal.pdf) for nominal fuel heat values.
- [Yanev & Staack 2026, Tables 4–6](https://doi.org/10.3390/aerospace13070566) for two UAM configurations, including hover at 6,000 ft and motor/electronics losses. [Sajid et al. 2026](https://doi.org/10.3390/designs10010009) for the Hawk rotor study. The software uses momentum theory, independent disks and a single operating condition.
- [DLR Design Challenge 2026, HEART](https://www.dlr.de/en/careers-and-education/research-and-promotion/dlr-design-challenge/overview/2026-theme-x-design-the-demonstrator-of-the-future/tudarmstadt_heart_report-1.pdf/@@download/file) and [FREYA](https://www.dlr.de/en/careers-and-education/research-and-promotion/dlr-design-challenge/overview/2026-theme-x-design-the-demonstrator-of-the-future/universitat-stuttgart_freya_report-1.pdf/@@download/file) are university design reports. The HEART exercise solves speed for CL = 0.8 and compares still-air glide. FREYA retains the reported drag breakdown even where it differs from the reported performance.
- [Xu et al. 2026, Eq. 11, Tables 3–6](https://doi.org/10.3390/aerospace13111060) for the box-wing mass fit. The cited domain is enforced.

Level flight, battery-equivalent mass, glide, non-overlapping rotor disks and helium displacement are idealized scenarios. This is educational software. Do not use for flight planning, operational decisions, safety assessment, manufacturing or airworthiness.

## analyses.json · 2026-12-28

Twelve additional bibliographic links join the publication index with the numerical examples. This supplement retains dates and identifiers separately from the 2024–2026 Crossref snapshot. The suggested layout is a search category. For example, an AD-1 reference on flutter methods links to a separate CRM V15 calculation.

- Measurement comparisons use [Revivo and Raveh on swept-wing aeroelasticity](https://doi.org/10.2514/1.J066240) and the [S10 data](https://doi.org/10.5281/zenodo.19114860), [Bauersfeld et al. on quadrotor wakes](https://arxiv.org/abs/2403.13321v3), [Bhamidipati et al. on X-57 dynamics](https://ntrs.nasa.gov/citations/20240007439) and [Spivey et al. on ground vibration](https://ntrs.nasa.gov/citations/20205006955).
- Input references cover the [X-57 pack and duty cycle](https://ntrs.nasa.gov/citations/20260009425), [CRM twist stations](https://ntrs.nasa.gov/citations/20200002395) and [CRM reference quantities](https://ntrs.nasa.gov/citations/20230004149).
- [NASA CRM tunnel measurements](https://commonresearchmodel.larc.nasa.gov/experiment-results-search/) supply wing–body pressure and force data. [Rivers and Dittberner](https://ntrs.nasa.gov/citations/20100025544) describe the NTF experiment. [Vassberg et al., Fig. 4](https://ntrs.nasa.gov/api/citations/20100025833/downloads/20100025833.pdf#page=20) provide the pressure station coordinates. [Doriski, DPW-8 WG3 workshop presentation, slide 31](https://www.aiaa-dpw.org/presentations/workshop2026/216-Doriski-DPW8-WG3-LHX-Presentation.pdf#page=31) identifies the NTF and Ames runs used here. The linked [comparison](../../../examples/volume/prisms/pressure/) concerns steady conditions. It does not reproduce the talk's unsteady simulations.
- Background for the algorithms includes [Rutkowski’s flutter analysis](https://ntrs.nasa.gov/citations/19780005094) and [Mavriplis on unstructured Euler equations](https://ntrs.nasa.gov/citations/19910015791).

The project supplies the search terms, translated labels, usage categories and application links. The original research remains with its authors. The license and processing of the flexible-wing FE decks, measured positions and derived data are documented in [DATA.txt](../volume/s10/data/DATA.txt) and [MOTION.txt](../../../examples/s10/MOTION.txt).
