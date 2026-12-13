/**
 * The hand-written profile prose: measured planets and deep-time
 * reconstructions. Kept out of the entry bundle on purpose — this module is
 * only ever read after someone runs the spectrometer, so it arrives through
 * a dynamic import in `lib/scan.ts` rather than on the first-load path.
 */
import type { Profile } from './spectrometer'

/**
 * Hand-written spectroscopic profiles for the measured bodies — the eight
 * planets and Pluto — facts, not values derived from the sculptor sliders.
 * Earth is keyed `temperate`, matching the preset it doubles as.
 */
export const REAL_PROFILES: Record<string, Profile> = {
    mercury:{atmoTitle:'No real atmosphere',pressure:'~10⁻¹⁵ bar',
      atmoSummary:'A surface-bound exosphere, not an atmosphere: atoms kicked off the ground by sunlight and the solar wind, then lost to space within hours. Ten thousand billion times thinner than Earth\u2019s air.',
      gases:[['O',42],['Na',29],['H2',22],['He',6],['K',0.5]],
      water:{state:'ice, in permanent shadow',dot:'#bcd7e8',detail:'Radar and neutron spectrometry found water ice on the floors of polar craters that have never seen sunlight, capped by a dark organic lag deposit. Everywhere else the daytime ground hits 430 °C.',sig:'Found by neutron counting and radar reflectivity rather than by colour — the deposits sit in darkness.'},
      surfLabel:'Crustal composition',pigs:['carbon','olivine'],
      compounds:[['Plagioclase feldspar','(Ca,Na)Al₂Si₂O₈',45,'#ded8c9','A pale calcium-rich silicate — the bulk of the crust.'],['Pyroxene & olivine','(Mg,Fe)SiO₃',30,'#9aa08c','Iron-poor for a rocky planet; almost all the iron sank into the oversized core.'],['Graphitic carbon','C',3,'#4d4750','A relic of an ancient graphite crust. Absorbs every wavelength equally, which is what makes Mercury so dark.'],['Sulphides (troilite)','FeS',2,'#c9b06a','Surprisingly sulphur-rich, a sign Mercury formed in very reducing conditions.'],['Water ice','H₂O',1,'#cfe6f2','Polar crater floors only.']],
      bio:{title:'No biosignature',dot:'#c9b0bb',desc:'No atmosphere to hold chemistry in place and no liquid water anywhere. Nothing here is even ambiguous.'},
      colorWhy:'Mercury has no air and no pigment. A graphite-darkened silicate crust reflects all visible wavelengths at roughly the same low level, so the eye reads neutral grey. Its only real colour is the faint amber glow of the sodium exosphere at 589 nm.',
      note:'Mercury\u2019s sodium tail streams millions of kilometres downwind of the planet and is bright enough to photograph from Earth.'},
    venus:{atmoTitle:'Crushing and sulphurous',pressure:'92 bar',
      atmoSummary:'Ninety-two times Earth\u2019s surface pressure and 464 °C, kept there by a runaway CO₂ greenhouse. The cloud deck is not water — it is droplets of concentrated sulphuric acid, 50–70 km up.',
      gases:[['CO2',96.5],['N2',3.5],['SO2',0.015],['Ar',0.007],['H2O',0.002],['CO',0.0017]],
      water:{state:'vapour only, ~20 ppm',dot:'#e0c49a',detail:'Venus is bone dry. What water it had was broken up by sunlight and the hydrogen lost to space — the leftover deuterium is 150× more abundant than on Earth, the fingerprint of a vanished ocean.',sig:'Measured by the 1.4 µm and 1.9 µm water bands, plus mass spectrometry from descent probes.'},
      surfLabel:'Clouds & surface',pigs:['sulfur','hematite','olivine'],
      compounds:[['Sulphuric-acid droplets','H₂SO₄',75,'#f0dda6','The clouds. They scatter every colour but absorb violet and UV, giving the creamy yellow tone.'],['Basalt (plagioclase + pyroxene)','—',60,'#9d968c','Volcanic plains covering ~80% of the surface, some of it geologically fresh.'],['Iron oxides','Fe₂O₃',6,'#b05a3c','Weathered rock; a faint rusty tinge under the acid haze.'],['Anhydrite & pyrite','CaSO₄, FeS₂',4,'#d8c98f','Sulphur cycling between rock and cloud, the engine of the whole system.']],
      bio:{title:'Disputed at best',dot:'#e0b070',desc:'A 2020 claim of phosphine (PH₃) in the cloud deck — a possible biosignature — has not held up under reanalysis. The surface is sterilising; the temperate cloud layer remains a long-shot argument.'},
      colorWhy:'Venus is a featureless cream-yellow because you never see the ground. Sulphur dioxide and sulphuric-acid droplets absorb violet and ultraviolet light while scattering the rest, so the reflected spectrum is bright and flat with the blue end shaved off.',
      note:'In ultraviolet the same clouds look strikingly banded and dark — an unidentified absorber, sometimes argued over as chemistry, sometimes as something stranger.'},
    temperate:{atmoTitle:'Nitrogen–oxygen, in disequilibrium',pressure:'1.01 bar',
      atmoSummary:'The only atmosphere we know that is chemically impossible without life: 21% free oxygen alongside methane, both of which should have reacted away long ago. Something replenishes them daily.',
      gases:[['N2',78.08],['O2',20.95],['Ar',0.93],['H2O',0.4],['CO2',0.042],['CH4',0.00019],['O3',0.00006]],
      water:{state:'liquid, ice and vapour at once',dot:'#5aa8d8',detail:'1.35 billion km³ of liquid water covering 71% of the surface, plus polar ice and atmospheric vapour. The only known world where all three phases are stable together.',sig:'Liquid water absorbs red light ~100× more strongly than blue; oceans therefore return blue. Vapour shows up at 720 and 940 nm.'},
      surfLabel:'Surface composition',pigs:['liquid','chloro','ice'],
      compounds:[['Feldspars','(K,Na,Ca)AlSi₃O₈',51,'#ded7c6','Half the crust by volume.'],['Quartz','SiO₂',12,'#e8e4dc','Clear silica, weathered into most of the world\u2019s sand.'],['Pyroxene & olivine','(Mg,Fe)SiO₃',15,'#8d9a80','Dark iron-magnesium rock; the ocean floor is made of it.'],['Chlorophyll-bearing biomass','C₅₅H₇₂MgN₄O₅',6,'#6f9e4a','The pigment that makes continents green — and the sharpest chemical evidence of life visible from space.'],['Calcite','CaCO₃',4,'#e4dfd0','Almost all of it laid down by living things; it locks carbon out of the air.'],['Halite & dissolved salts','NaCl',2,'#eeeae4','35 g per litre of seawater.']],
      bio:{title:'Confirmed',dot:'#7fae62',desc:'Free O₂ plus CH₄ together, a vegetation red edge at 700 nm, and seasonal CO₂ swings. Any of the three would be suggestive; all three at once is decisive.'},
      colorWhy:'Two effects stacked. Nitrogen molecules scatter blue sunlight far more than red (Rayleigh scattering, ∝ 1/λ⁴), which paints the sky; liquid water absorbs red about a hundred times harder than blue, which paints the oceans. Chlorophyll adds green by absorbing at 430 and 662 nm and reflecting what falls between.',
      note:'Earth\u2019s 760 nm oxygen band is the single feature astronomers most want to find in the spectrum of another planet.'},
    mars:{atmoTitle:'Thin, cold, carbon dioxide',pressure:'0.006 bar',
      atmoSummary:'Less than 1% of Earth\u2019s pressure — below the triple point of water, so liquid water boils and freezes at the same time. Up to a third of the air freezes onto the winter pole each year and comes back in spring.',
      gases:[['CO2',95.3],['N2',2.6],['Ar',1.9],['O2',0.16],['CO',0.06],['H2O',0.03]],
      water:{state:'ice, kilometres thick',dot:'#a8cfe0',detail:'The polar caps hold enough water ice to cover the planet metres deep, under a seasonal veneer of CO₂ dry ice. Buried mid-latitude glaciers and briny perchlorate seeps make up the rest. Ancient river valleys and deltas say it once flowed freely.',sig:'Detected by orbital radar sounding, the 1.5 and 2.0 µm ice bands, and neutron spectrometry of buried hydrogen.'},
      surfLabel:'Surface composition',pigs:['hematite','olivine','co2ice'],
      compounds:[['Plagioclase feldspar','(Ca,Na)Al₂Si₂O₈',30,'#cfc1ae','The pale bulk of the basaltic crust.'],['Pyroxene','(Mg,Fe)SiO₃',25,'#8a8574','Dark volcanic rock; visible where wind strips the dust away.'],['Olivine','(Mg,Fe)₂SiO₄',13,'#8ea06a','Weathers fast in water — its survival says Mars has been dry a very long time.'],['Nanophase ferric oxide','Fe₂O₃',8,'#b8502e','The pigment. Grains a few nanometres across, coating everything; this alone makes Mars red.'],['Sulphates (jarosite, gypsum)','KFe₃(SO₄)₂(OH)₆',6,'#dcc98d','Can only form in acidic water — direct mineral evidence of a wet past.'],['Perchlorate salts','Mg(ClO₄)₂',0.6,'#e6e0ce','Lower water\u2019s freezing point to −70 °C, which is how brines can still be liquid.']],
      bio:{title:'Unresolved',dot:'#e0b070',desc:'Curiosity measures seasonal methane pulses in Gale Crater that the Trace Gas Orbiter cannot see from above. Either the chemistry is stranger than expected, or something is producing it. Organic molecules are confirmed in the mudstones; their origin is not.'},
      colorWhy:'One mineral does all the work. Ferric iron (Fe³⁺) in nanophase hematite absorbs strongly from 400–550 nm — the whole blue-green half of the spectrum — and reflects everything past 600 nm. Rust, on a planetary scale. The thin CO₂ air adds almost no colour of its own, which is why Martian sunsets are blue: dust scatters red forward and lets blue through around the sun.',
      note:'Viking\u2019s first colour pictures were released too red, then corrected, then argued about for decades. The real Mars is more butterscotch than crimson.'},
    jupiter:{atmoTitle:'Hydrogen, helium and chemistry',pressure:'no surface',
      atmoSummary:'Essentially the composition of the Sun, minus the fusion. There is no ground: pressure simply rises until hydrogen turns into a metallic liquid. The visible cloud tops are three decks of condensing ices.',
      gases:[['H2',89.8],['He',10.2],['CH4',0.3],['NH3',0.026],['H2O',0.04],['C2H6',0.0006]],
      water:{state:'vapour and ice, deep in the cloud decks',dot:'#a8cfe0',detail:'Juno finds water making up ~0.25% of the molecules at the equator — patchy, and much less than expected elsewhere. It condenses into a deep cloud layer far below the ammonia we can see.',sig:'Measured by microwave sounding straight through the cloud tops, not by reflected colour.'},
      surfLabel:'Cloud decks',pigs:['ice'],
      compounds:[['Ammonia ice','NH₃',55,'#efe9de','The top deck. Bright white, reflects all visible wavelengths — the pale zones.'],['Ammonium hydrosulphide','NH₄SH',25,'#c19a68','The middle deck. Sunlight breaks it into sulphur compounds that absorb blue — the tan and brown belts.'],['Water ice','H₂O',12,'#cfe6f2','The deepest visible deck, only glimpsed through gaps.'],['Hydrocarbon haze','C₂H₆, C₂H₂',5,'#dcc9a0','Photochemical smog above everything, made from methane broken by UV.'],['Phosphine & hydrazine','PH₃, N₂H₄',1,'#e8d0b8','Dredged up from below; candidate colourants for the Great Red Spot.']],
      bio:{title:'No biosignature',dot:'#c9b0bb',desc:'None here. The interest is in the moons: Europa hides a salt-water ocean under its ice shell, and its surface shows sodium chloride and sulphates from below.'},
      colorWhy:'The bands are a two-substance story. White ammonia-ice clouds reflect everything; where the deck is thinner you see down onto ammonium-hydrosulphide products that absorb the blue end, so those stripes read tan, ochre and brown. Methane removes some far red, but at 0.3% it cannot compete.',
      note:'The exact chromophore of the Great Red Spot is still unidentified — the best candidates are ammonia-and-acetylene products cooked by ultraviolet light at the cloud tops.'},
    saturn:{atmoTitle:'Hydrogen under a hydrocarbon haze',pressure:'no surface',
      atmoSummary:'Even more hydrogen-dominated than Jupiter and colder, so the ammonia clouds sit deeper and a thick photochemical haze covers the whole planet, smoothing out the banding.',
      gases:[['H2',96.3],['He',3.25],['CH4',0.45],['NH3',0.0125],['C2H6',0.0007]],
      water:{state:'ice — and the rings are almost nothing else',dot:'#cfe6f2',detail:'The rings are 95–99% water ice, in grains from smoke-sized to house-sized, spread across 280,000 km but only tens of metres thick. Deeper down, water vapour condenses far below the visible cloud tops.',sig:'The rings\u2019 ice is identified by its 1.5, 2.0 and 3.0 µm absorption bands — an unmistakable water-ice spectrum.'},
      surfLabel:'Clouds, haze & rings',pigs:['ice'],
      compounds:[['Water ice (rings)','H₂O',96,'#dff0f7','The rings, almost pure. Bright because fresh ice reflects nearly all visible light.'],['Ammonia ice','NH₃',50,'#f0ead8','Cloud deck, deeper and colder than Jupiter\u2019s.'],['Hydrocarbon haze','C₂H₆, C₂H₂',20,'#e6cf9c','A thick UV-made smog. It mutes contrast and adds the gold.'],['Silicate & organic ring dust','—',3,'#c4ae8e','Darkens some rings and the gaps; slowly raining in from outside.']],
      bio:{title:'No biosignature here',dot:'#c9b0bb',desc:'But Enceladus vents salt water, silica, methane and molecular hydrogen from a subsurface ocean, straight through the E ring — the most directly sampled habitable environment beyond Earth.'},
      colorWhy:'Pale gold rather than banded brown. Sunlight breaking methane apart high in the atmosphere builds a deep hydrocarbon haze that absorbs blue slightly and scatters the rest, veiling the ammonia clouds below. The result is a soft, low-contrast butterscotch.',
      note:'Cassini tasted the Enceladus plume by flying through it, and found the chemical ingredients for life in the spray.'},
    uranus:{atmoTitle:'Methane-tinted hydrogen',pressure:'no surface',
      atmoSummary:'Hydrogen and helium with an unusually large helping of methane — enough to control the colour completely. Below sits a hot, dense fluid mantle of water, ammonia and methane, not a rocky surface.',
      gases:[['H2',82.5],['He',15.2],['CH4',2.3],['H2S',0.0008]],
      water:{state:'a hot supercritical water–ammonia mantle',dot:'#8fc7ff',detail:'Most of the planet by mass is a scorching, electrically conducting fluid of water, ammonia and methane — often called an "ice" mantle, though it is nothing like ice. No liquid ocean in any familiar sense.',sig:'Inferred from density, gravity and magnetic field rather than observed directly.'},
      surfLabel:'Clouds & haze',pigs:[],
      compounds:[['Methane ice clouds','CH₄',60,'#cfe9ea','Condense at the top of the troposphere; the source of the colour.'],['Hydrogen sulphide clouds','H₂S',20,'#dfe0cf','Confirmed spectroscopically in 2018 — the deck below the methane.'],['Photochemical haze','C₂H₂, C₂H₆',18,'#e8ecec','A thick aerosol layer that pales the cyan toward white.'],['Ammonia hydrates','NH₃·H₂O',2,'#e4eef2','Deeper still, mixed into the mantle fluid.']],
      bio:{title:'No biosignature',dot:'#c9b0bb',desc:'No surface, no liquid-water interface, and temperatures at the cloud tops near −220 °C.'},
      colorWhy:'Pure methane absorption. CH₄ absorbs hard from about 600 nm outward — all the orange, red and near-infrared — while leaving blue and green untouched. What escapes back to your eye is cyan. A thick white haze layer dilutes it, which is why Uranus is paler than Neptune despite similar chemistry.',
      note:'Uranus is tipped 98° over, so each pole spends 42 years in continuous sunlight and 42 in darkness.'},
    neptune:{atmoTitle:'Methane-tinted hydrogen, less haze',pressure:'no surface',
      atmoSummary:'Almost the same recipe as Uranus but warmer inside and less hazy, with the fastest winds in the solar system — over 2,000 km/h.',
      gases:[['H2',80],['He',19],['CH4',1.5],['H2S',0.0005]],
      water:{state:'a hot supercritical water–ammonia mantle',dot:'#8fc7ff',detail:'Like Uranus, most of Neptune is a dense hot fluid of water, ammonia and methane under enormous pressure. Deeper down the pressure may crack methane into diamond.',sig:'Inferred from bulk density and gravity, not from reflected light.'},
      surfLabel:'Clouds & haze',pigs:[],
      compounds:[['Methane ice clouds','CH₄',65,'#bcd8f0','White cloud tops rising above the blue.'],['Hydrogen sulphide clouds','H₂S',18,'#d4dcd8','The deck below.'],['Photochemical haze','C₂H₂, C₂H₆',12,'#dde6ee','Thinner than Uranus\u2019s — the whole reason Neptune looks deeper blue.'],['Ammonia hydrates','NH₃·H₂O',3,'#dce8f0','Mixed into the mantle fluid.']],
      bio:{title:'No biosignature',dot:'#c9b0bb',desc:'Cloud tops near −220 °C, no surface. Triton, captured and geologically active, is the more interesting target.'},
      colorWhy:'The same methane absorption as Uranus, cutting away everything past 600 nm — but with a thinner haze layer above it, so less white light is scattered back to dilute the cyan. A 2024 reanalysis showed the two planets are far closer in true colour than the classic images suggested.',
      note:'Neptune was found by mathematics before it was found by telescope: Le Verrier predicted where to point.'},
    pluto:{atmoTitle:'Thin nitrogen, seasonally alive',pressure:'~13 µbar',
      atmoSummary:'A hundred-thousandth of Earth’s pressure, and it is not permanent: the air is nitrogen evaporating off the surface ice, thickest near perihelion and expected to mostly freeze back out as Pluto swings away from the Sun. Haze layers stack more than 200 km deep.',
      gases:[['N2',99],['CH4',0.5],['CO',0.05],['CH4h',0.01]],
      water:{state:'ice — as bedrock',dot:'#bcd7e8',detail:'At −230 °C water ice is as rigid as granite, and Pluto uses it that way: mountains of it stand 6 km over Sputnik Planitia, floating in denser nitrogen ice like icebergs. A liquid ocean may survive far beneath the heart.',sig:'Water-ice bands at 1.5 and 2.0 µm show through wherever the nitrogen and methane frosts thin out.'},
      surfLabel:'Surface ices',pigs:['ice'],
      compounds:[['Nitrogen ice','N₂',55,'#e8f0f4','Sputnik Planitia — the western lobe of the heart — is a churning glacier of it, its polygonal convection cells overturning every ~500,000 years.'],['Methane ice','CH₄',20,'#dfe8dc','Frosts ridges and crater rims, and builds the bladed terrain of Tartarus Dorsa.'],['Water ice','H₂O',15,'#cfe6f2','The bedrock and the mountains; too rigid at these temperatures to flow at all.'],['Carbon-monoxide ice','CO',5,'#e4e8ea','Mixed into the nitrogen plains — a marker of the freshest ice.'],['Tholins','CₓHᵦNᵧ',4,'#b5713f','Sunlight-cooked organics, staining Cthulhu Macula the red-brown of old varnish.']],
      bio:{title:'No biosignature',dot:'#c9b0bb',desc:'The surface is −230 °C and the air is a whisper. The one ambiguity worth naming sits underneath: if the subsurface ocean is real, it has been dark and sealed for four billion years.'},
      colorWhy:'Tholins do the painting: sunlight breaking methane and nitrogen apart builds organics that absorb blue, so the old terrains read tan to red-brown. The heart stays bright because fresh nitrogen ice reflects everything. And the haze scatters blue exactly the way a thin atmosphere should — photographed against the dark, Pluto’s sky is a ring of blue.',
      note:'New Horizons crossed 4.8 billion km over nine and a half years for one afternoon of close-ups — and the heart was visible from the first approach frames.'}
  }

/**
 * Reconstructions of worlds that existed but were never measured — deep-time
 * Earth and Mars, built from rock, isotope and model evidence. Every profile
 * says "reconstructed" in its first breath, because this project does not let
 * an inference sit next to a measurement unlabelled.
 */
// The historical record constrains constituents, not a precise global
// composition. Give each candidate the same inclusion weight for the line
// lookup. The scan formatter omits concentrations and abundance bars.
export const ANCIENT_PROFILES: Record<string, Profile> = {
  archean: {
    atmoTitle: 'Reconstructed · An oxygen-poor atmosphere',
    pressure: 'Uncertain',
    atmoSummary: 'Sulfur isotopes preserved in ancient rocks indicate very little atmospheric oxygen. Nitrogen and carbon dioxide were present. Methane could have produced episodes of haze.',
    gases: [['N2',1],['CO2',1],['CH4',1],['H2O',1]],
    water: {state:'Liquid oceans',dot:'#3a7a8f',detail:'Marine sediments record oceans. How much land stood above sea level at this time is still debated.',sig:'Water bands show where vapor could absorb light.'},
    surfLabel:'Examples in the rock record',pigs:['liquid','olivine'],
    compounds:[['Basalt','Volcanic rock',1,'#5f584f','Ancient lava flows preserve evidence of volcanism.'],['Banded iron formations','Iron-rich layers',1,'#965444','Chemical sediments record changes in seawater chemistry.']],
    bio:{title:'Evidence of microbial life',dot:'#8fd0c9',desc:'Microbial structures and carbon isotopes support early life. A methane line alone cannot identify its source.'},
    colorWhy:'The ocean, volcanic islands and amber rim illustrate one possible scene. The frequency and density of organic haze are uncertain.',
    note:'The illustration predates the plate model. The outlines of the islands are invented.'
  },
  proterozoic: {
    atmoTitle:'Reconstructed · Oxygen present',
    pressure:'Uncertain',
    atmoSummary:'Oxygen had accumulated in the atmosphere. Geological evidence does not give a precise global mixing ratio at this date.',
    gases:[['N2',1],['O2',1],['CO2',1],['H2O',1]],
    water:{state:'Liquid oceans',dot:'#3f7fb5',detail:'Marine rocks preserve evidence of shallow seas and varying oxygen conditions in the oceans.',sig:'The simulation shows candidate bands for liquid water and vapor.'},
    surfLabel:'Examples in the rock record',pigs:['liquid','hematite'],
    compounds:[['Granite and gneiss','Continental rocks',1,'#d8cfc0','Remnants of ancient continental crust preserve clues to plate collisions.'],['Red beds','Iron oxides',1,'#b05a3c','Oxidized sediment records exposure to oxygen.']],
    bio:{title:'Life in the oceans',dot:'#a8cf70',desc:'Fossils document microbial life and eukaryotes. The model cannot establish their global abundance.'},
    colorWhy:'Ocean blue and bare rock distinguish ocean basins from reconstructed continental blocks. Color and cloud cover are illustrative.',
    note:'The plate model places continental fragments during the assembly of Rodinia. Ancient sea levels and coastlines remain uncertain.'
  },
  noachian: {
    atmoTitle:'Reconstructed · Early Mars',
    pressure:'Uncertain',
    atmoSummary:'Valley networks and lake deposits indicate episodes of surface water. Their duration and the atmospheric conditions that sustained them are debated.',
    gases:[['CO2',1],['N2',1],['H2O',1]],
    water:{state:'Rivers and lakes',dot:'#4a7a9f',detail:'Channels, deltas and clay minerals record water on early Mars. The size and persistence of a possible northern ocean remain open questions.',sig:'A water band alone does not establish a global ocean.'},
    surfLabel:'Geological evidence',pigs:['hematite','olivine'],
    compounds:[['Basalt','Volcanic rock',1,'#6f6558','Volcanic materials are widespread on Mars.'],['Clays','Altered minerals',1,'#9a7a5f','Some ancient minerals formed through interaction with liquid water.']],
    bio:{title:'Life unknown',dot:'#e0b070',desc:'Potentially habitable conditions do not establish the presence of organisms.'},
    colorWhy:'The viewer uses a present-day Mars map as a geographic reference. Surface colors and lighting do not reconstruct a particular Noachian climate.',
    note:'This overview combines evidence from across the Noachian. Individual features need not have formed at the same time.'
  },
}
