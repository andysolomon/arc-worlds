"""Offline geospatial build. See public/history/SOURCES.md for data and environment."""
from pathlib import Path
import hashlib
import json
import sys
import zipfile
import tempfile
import subprocess

import numpy as np
import pygplates as plates
from rasterio.features import rasterize
from rasterio.transform import from_bounds
from scipy.ndimage import gaussian_filter, zoom

ROOT = Path(__file__).resolve().parents[1]
AGES = json.loads((ROOT / 'src/data/earth-ages.json').read_text())
W, H = 672, 336
assert len(AGES) == 36 and AGES[-1] == 3000
archive = Path(sys.argv[1])
if hashlib.md5(archive.read_bytes()).hexdigest() != '4a032d3ab46e6023d14add8a54b6a541':
    raise ValueError('Expected Cao et al. Zenodo 13628813')

with tempfile.TemporaryDirectory() as tmp:
    with zipfile.ZipFile(archive) as model:
        model.extractall(tmp)
    root = Path(tmp) / '1.8Ga_model_GSF'
    rotations = plates.RotationModel([str(root / f'{span}_rotfile.rot') for span in ('1000_0', '1800_1000')])
    coasts, continents = [plates.FeatureCollection(str(root / f'shapes_{key}.gpmlz')) for key in ('coasts','continents')]

def coverage(features, age):
    """Rasterize spherical polygons, splitting the antimeridian before projection."""
    geoms = []
    plates.reconstruct(features, rotations, geoms, age, anchor_plate_id=0)
    split = plates.DateLineWrapper()
    polygons = []
    for feature in geoms:
        for geom in split.wrap(feature.get_reconstructed_geometry(), .3):
            ring = [(p.get_longitude(), p.get_latitude()) for p in geom.get_exterior_points()]
            if len(ring) >= 3:
                polygons.append({'type':'Polygon','coordinates':[ring + [ring[0]]]})
    grid = rasterize(polygons, out_shape=(H*3,W*3), transform=from_bounds(-180,-90,180,90,W*3,H*3))
    return grid.reshape(H,3,W,3).mean(axis=(1,3))

# Cartographic styling, not a claim about historical elevation, vegetation or ocean color.
rng = np.random.default_rng(67431)
def noise(scale):
    return zoom(rng.normal(size=(H//scale,W//scale)),scale,order=1,mode='grid-wrap')

grain = noise(1)*.4 + noise(2)*.46 + noise(4)*.53 + noise(8)*.56 + noise(16)*.65
lat = np.abs(np.linspace(-90,90,H)[:,None])
arid = np.exp(-((lat-27)/12)**2)
def rgb(field, color):
    return field[:,:,None]*np.array(color)

def earth(age):
    if age <= 1800:
        land = coverage(coasts, age)
        shelf = coverage(continents, age)
    else:
        # No plate model for 3 Ga. An illustrative ocean with sparse volcanic islands.
        islands = noise(16) + .32*grain
        land = np.clip((islands-1.92)*5,0,1)
        shelf = gaussian_filter(land,3)*2
    near = gaussian_filter(land, 1.6, mode=('nearest','wrap'))
    water = rgb(np.ones_like(land), (13,44,78) if age < 3000 else (15,59,85))
    water += rgb(shelf, (6,29,30)) + rgb(near, (44,90,80)) + rgb(grain,(1,2,3))
    rock = rgb(np.ones_like(land), (157,125,89) if age < 3000 else (101,87,76))
    if age <= 360:
        rock += rgb(np.clip(1-arid+.16*grain,0,1),(-86,-33,-39))
    rock += rgb(grain,(19,16,14)) + rgb(1-near,(66,56,46))
    return np.clip(rgb(land,[1,1,1])*rock + rgb(1-land,[1,1,1])*water,0,255).astype('uint8')

atlas = np.zeros((6*H,6*W,3),dtype='uint8')
for i, age in enumerate(AGES):
    y,x = divmod(i,6)
    atlas[y*H:(y+1)*H,x*W:(x+1)*W] = earth(age)
    print(age,flush=True)
with tempfile.NamedTemporaryFile(suffix='.ppm') as file:
    file.write(f'P6\n{6*W} {6*H}\n255\n'.encode()+atlas.tobytes())
    file.flush()
    subprocess.run(['cwebp','-quiet','-q','93',file.name,'-o',str(ROOT/'public/history/earth.webp')],check=True)
