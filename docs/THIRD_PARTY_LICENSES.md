# Third-Party Licenses

Joy bundles offline American and British spelling dictionaries, a Hunspell engine, and a grammar checker so live proofreading works without network calls in both Classic and Pioneer editions.

## `dictionary-en` (SCOWL en_US Hunspell Dictionary, v2020.12.07 / npm v4.0.0)

- **Source**: https://github.com/wooorm/dictionaries/tree/main/dictionaries/en (derived from SCOWL: http://wordlist.sourceforge.net)
- **License**: `(MIT AND BSD)`
- **Packaging**: Copyright (c) Titus Wormer (MIT License)
- **Word list & affix data**: Collective work Copyright 2000–2018 by Kevin Atkinson, with affix data derived from Geoff Kuenning's Ispell (BSD License) and contributions from Alan Beale (12Dicts / ENABLE).

Permission to use, copy, modify, distribute, and sell the SCOWL word lists, associated scripts, output created from the scripts, and documentation for any purpose is granted without fee, provided that the copyright notice and permission notice appear in supporting documentation. The full upstream notice is shipped in `node_modules/dictionary-en/license`.

## `nspell` (v2.1.5)

- **Source**: https://github.com/wooorm/nspell
- **License**: MIT License
- **Copyright**: Copyright (c) 2016 Titus Wormer <tituswormer@gmail.com>

## `dictionary-en-gb` (SCOWL en_GB-ise Hunspell Dictionary, v2020.12.07 / npm v3.0.0)

- **Source**: https://github.com/wooorm/dictionaries/tree/main/dictionaries/en-GB (derived from SCOWL: http://wordlist.sourceforge.net)
- **License**: `(MIT AND BSD)`. The full upstream notice is shipped in `node_modules/dictionary-en-gb/license`.

## `harper.js` (v3.2.0)

- **Source**: https://github.com/automattic/harper
- **License**: Apache License 2.0. The full text is shipped in `node_modules/harper.js/LICENSE`.
- **Use**: the unmodified WebAssembly build, run in a worker on this computer.

## WordNet 3.0 (Princeton University), through `wordnet-db` (npm v3.1.14)

- **Source**: https://wordnet.princeton.edu
- **Use**: `src/data/thesaurus/words.txt`, a shortened form of the database made by `scripts/build-thesaurus.mjs`. Joy reads it on this computer.

> WordNet Release 3.0
>
> This software and database is being provided to you, the LICENSEE, by
> Princeton University under the following license. By obtaining, using
> and/or copying this software and database, you agree that you have
> read, understood, and will comply with these terms and conditions.:
>
> Permission to use, copy, modify and distribute this software and
> database and its documentation for any purpose and without fee or
> royalty is hereby granted, provided that you agree to comply with
> the following copyright notice and statements, including the disclaimer,
> and that the same appear on ALL copies of the software, database and
> documentation, including modifications that you make for internal
> use or for distribution.
>
> WordNet 3.0 Copyright 2006 by Princeton University. All rights reserved.
>
> THIS SOFTWARE AND DATABASE IS PROVIDED "AS IS" AND PRINCETON
> UNIVERSITY MAKES NO REPRESENTATIONS OR WARRANTIES, EXPRESS OR
> IMPLIED. BY WAY OF EXAMPLE, BUT NOT LIMITATION, PRINCETON
> UNIVERSITY MAKES NO REPRESENTATIONS OR WARRANTIES OF MERCHANT-
> ABILITY OR FITNESS FOR ANY PARTICULAR PURPOSE OR THAT THE USE
> OF THE LICENSED SOFTWARE, DATABASE OR DOCUMENTATION WILL NOT
> INFRINGE ANY THIRD PARTY PATENTS, COPYRIGHTS, TRADEMARKS OR
> OTHER RIGHTS.
>
> The name of Princeton University or Princeton may not be used in
> advertising or publicity pertaining to distribution of the software
> and/or database. Title to copyright in this software, database and
> any associated documentation shall at all times remain with
> Princeton University and LICENSEE agrees to preserve same.

## RustCrypto `argon2` and `chacha20poly1305`

- **Source**: https://github.com/RustCrypto/password-hashes and https://github.com/RustCrypto/AEADs
- **License**: MIT or Apache License 2.0
- **Use**: encrypted sync.

## Book typefaces

- **Source**: https://github.com/fontsource/font-files
- **License**: SIL Open Font License 1.1. The full text is beside each typeface in `src/assets/book-fonts`, including Courier Prime for scripts.
