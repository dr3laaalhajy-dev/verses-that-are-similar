CREDITS.md
# دروب الفجر · Durub al-Fajr

The district, buildings, interiors, doors, street furniture, fountain, foliage, river valley and distant skyline were built for this project in JavaScript. The surface designs on layers 19–29, the lighting data, interface ornament and shaders are original. The fictional setting draws on Abbasid architecture.

## Music and sound

*First Light* is an original instrumental piece. The score, synthesis and variations are in `src/score.js`. Wind, rustling fabric, birds, splashes, carpet steps, additional foot and door transients and room responses are synthesized in `src/audio.js`.

The following locally bundled environmental recordings were released under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). The license is identified on each original asset page.

- [100 CC0 SFX 2 by rubberduck](https://opengameart.org/content/100-cc0-sfx-2) supplies the two water loops, door sounds 03 and 04 and wooden footsteps 01–04. The Ogg files in `public/audio` omit the original `sfx100v2_` prefix.

`stone_steps.wav` holds eight steps cut from [Footsteps on Stone](https://jochi.bandcamp.com/track/footsteps-on-stone) by Jochi, made softer. It is not CC0: it remains the author's, is free to use in projects and may not be redistributed on its own, so it is not in this repository.

## Surface maps and sky

The following sources are [Poly Haven assets licensed under CC0](https://polyhaven.com/license). Each link leads to the asset page. Material maps were rescaled, normalized, tinted and packed into local color, tangent-normal, roughness and height layers. Only the sky hemispheres of the two HDR exposures are used. Buildings, trees, water and terrain are rendered geometry.

- [Scythian Tombs (Pure Sky)](https://polyhaven.com/a/scythian_tombs_puresky) by Sergej Majboroda, with sky edits by Jarod Guest.
- [Kloofendal 38d Partly Cloudy (Pure Sky)](https://polyhaven.com/a/kloofendal_38d_partly_cloudy_puresky) by Greg Zaal, with sky edits by Jarod Guest.

|Layer|Source|Artists|
|---|---|---|
|0|[Grey Plaster 02](https://polyhaven.com/a/grey_plaster_02)|Rob Tuytel|
|1|[Clay Plaster](https://polyhaven.com/a/clay_plaster)|Amal Kumar|
|2|[Medieval Red Brick](https://polyhaven.com/a/medieval_red_brick)|Rob Tuytel|
|3|[Church Bricks 02](https://polyhaven.com/a/church_bricks_02)|Rob Tuytel|
|4|[White Sandstone Blocks 02](https://polyhaven.com/a/white_sandstone_blocks_02)|Rob Tuytel|
|5|[Red Sandstone Pavement](https://polyhaven.com/a/red_sandstone_pavement)|Amal Kumar|
|6|[Cobblestone Floor 05](https://polyhaven.com/a/cobblestone_floor_05)|Rob Tuytel|
|7|[Stone Floor](https://polyhaven.com/a/stone_floor)|Dimitrios Savva|
|8|[Rough Wood](https://polyhaven.com/a/rough_wood)|Rob Tuytel|
|9|[Wood Cabinet Worn Long](https://polyhaven.com/a/wood_cabinet_worn_long)|Dimitrios Savva, Rico Cilliers|
|10|[Wood Peeling Paint Weathered](https://polyhaven.com/a/wood_peeling_paint_weathered)|Rob Tuytel, Dimitrios Savva|
|11|[Rough Linen](https://polyhaven.com/a/rough_linen)|colormass, Rico Cilliers|
|12|[Palm Bark](https://polyhaven.com/a/palm_bark)|Charlotte Baglioni|
|13|[Grey Plaster 03](https://polyhaven.com/a/grey_plaster_03)|Rob Tuytel|
|14|[Marble 01](https://polyhaven.com/a/marble_01)|Rob Tuytel|
|15|[Rough Plaster Broken](https://polyhaven.com/a/rough_plaster_broken)|Rob Tuytel|
|16|[Rough Plasterbrick 05](https://polyhaven.com/a/rough_plasterbrick_05)|Rob Tuytel|
|17|[Gravelly Sand](https://polyhaven.com/a/gravelly_sand)|Dario Barresi|
|18|[Slumped Mortar Brick](https://polyhaven.com/a/slumped_mortar_brick)|Dimitrios Savva|

## The Dome of the Rock and al-Aqsa scene

The positions and outlines of the buildings, gates, arcades, walls and trees, and of the town around the compound, are based on map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the [Open Database License (ODbL)](https://opendatacommons.org/licenses/odbl/). The models themselves are built for this project in JavaScript.

The heights of the ground around the compound come from the [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) dataset (Mapzen, hosted by AWS), which draws on [several open sources](https://github.com/tilezen/joerd/blob/master/docs/attribution.md), among them SRTM data courtesy of the U.S. Geological Survey.

## Software and typography

- [Three.js](https://threejs.org/) 0.180.0, [MIT license](LICENSES/three.txt).
- [Amiri](https://github.com/aliftype/amiri) by the Amiri Project Authors, [SIL Open Font License 1.1](LICENSES/Amiri.txt).
- [Noto Sans Arabic](https://github.com/notofonts/arabic) by the Noto Project Authors, [SIL Open Font License 1.1](LICENSES/Noto-Sans-Arabic.txt).

The Arabic font subsets are bundled locally via Fontsource. The offline lighting tools use Embree via embreex. Package versions are fixed in `package-lock.json` and `scripts/requirements.txt` in the full project.


LICENSES/Amiri.txt
Copyright 2010-2022 The Amiri Project Authors (https://github.com/aliftype/amiri). Amiri-Italic.ttf: Copyright 2010-2022 The Amiri Project Authors (https://github.com/aliftype/amiri). Amiri-Bold.ttf: Copyright 2010-2022 The Amiri Project Authors (https://github.com/aliftype/amiri). Amiri-BoldItalic.ttf: Copyright 2010-2022 The Amiri Project Authors (https://github.com/aliftype/amiri).

This Font Software is licensed under the SIL Open Font License, Version 1.1.
This license is copied below, and is also available with a FAQ at:
http://scripts.sil.org/OFL


-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded,
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.


LICENSES/Noto-Sans-Arabic.txt
Copyright 2022 The Noto Project Authors (https://github.com/notofonts/arabic)

This Font Software is licensed under the SIL Open Font License, Version 1.1.
This license is copied below, and is also available with a FAQ at:
http://scripts.sil.org/OFL


-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded,
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.


LICENSES/three.txt
The MIT License

Copyright © 2010-2025 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
