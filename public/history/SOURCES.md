# Deep time in Arc Worlds

## Plate positions

The Earth maps for 5 to 1,800 million years ago use [Cao et al. (2024), Earth’s tectonic and plate boundary evolution over 1.8 billion years](https://zenodo.org/records/13628813), distributed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The authors are Xianzhi Cao, Alan S. Collins, Sergei Pisarevsky, Nicolas Flament, Sanzhong Li, Derrick Hasterok and R. Dietmar Müller. Arc Worlds adapted the data for the globe.

We used both rotation files with anchor plate 0. For each date, pyGPlates rotated the model’s coastline fragments and continental outlines, split polygons at the date line and projected the result on an equirectangular grid. The 35 maps show relative continental positions in one model. The outlines trace surviving crust and portions of present-day coasts. They cannot resolve ancient sea level or the precise boundary between land and sea. Earlier configurations are especially uncertain. For context, see [Li et al. on Rodinia](https://www.sciencedirect.com/science/article/pii/S0301926807001635) and [USGS on Pangaea](https://pubs.usgs.gov/gip/dynamic/historical.html).

Colors, local terrain, weather, speed of rotation, lighting and cloud cover are illustrative. The palette helps distinguish ocean basins, continental margins and land. It does not reconstruct vegetation, temperature or ice extent. For example, the 700 Ma map shows the plate layout beneath the [Sturtian glaciation](https://pmc.ncbi.nlm.nih.gov/articles/PMC8596011/). The globe turns to show older continental fragments. The playback advances one available map at a time, so elapsed geological time per step varies.

## Early Earth and Mars

The 3,000 Ma view is an original ocean-dominated illustration outside the model’s range. The islands are hypothetical. The atmosphere had very little oxygen. Methane haze is one possibility. See [Catling and Zahnle, The Archean atmosphere](https://pmc.ncbi.nlm.nih.gov/articles/PMC7043912/) and [Oxygenation of the Mesoproterozoic ocean and the evolution of complex eukaryotes](https://www.nature.com/articles/s41561-018-0111-y).

For the Noachian overview we use the modern Mars map for orientation. The overview combines evidence from different sites and times. [NASA describes ancient valley networks and the constraints on past habitability](https://www.nasa.gov/solar-system/nasa-funded-study-extends-period-when-mars-could-have-supported-life/). The reconstruction makes no assumption that a particular ocean shoreline or a continuously warm climate existed at 4,000 Ma.

The present-day Earth and Mars maps and Earth cloud overlay come from [Solar System Scope](https://www.solarsystemscope.com/textures/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Earth cloud patterns also illustrate weather in the past. Historical spectra show possible constituents, with no measured ancient concentrations implied.

## Reproducing the atlas

Use the pinned data archive from the Zenodo record above, the WebP command line encoder and an isolated Python 3.12 environment. The build checks the archive against the published MD5. The runtime reads only the compressed atlas and the date index.

```sh
uv run --python 3.12 --with pygplates==1.1.0 --with rasterio==1.5.2 --with scipy==1.18.1 --with numpy==2.5.5 scripts/build-earth-atlas.py /path/to/1.8Ga_model_GSF.zip
```

Tiles are in the order listed in src/data/earth-ages.json, starting at the upper left. Each tile is 672 × 336 pixels. The final tile is the Archean illustration.
