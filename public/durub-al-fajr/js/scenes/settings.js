// What differs between the scenes that share the engine in game.js. The quality tiers, chunk
// streaming, distance proxies and controls are the engine's own and are the same for every scene.
import { bearingToDirection, bearingToYaw } from "./qibla.js";
import { REACH, pace } from "./pace.js";

/** Madinat Matin: exactly the numbers the engine was written with. */
const CITY = {
  id: "city",
  title: "مدينة متين",
  place: "المدينة",
  sounds: "صوت المدينة", // the name of the volume in the pause menu
  isHeard: () => true, // which sound files are downloaded
  surface: () => "stone", // underfoot, where no floor of its own is laid
  halaqat: true,
  bakedLight: true, // probes.bin, transfer.bin and lamps.bin were computed for the city only
  fountain: true,
  walkLimit: 76, // the player is put back beyond this distance from the origin
  safeLimit: 74.5, // last distance remembered as a safe place
  mobileHorizon: 84, // phones skip far scenery (lod 3) beyond this
  cameraFar: 355,
  shadow: { size: 194, center: [0, 5, 0], distance: 131, far: 285 },
  // The phone tier draws no shadow maps, and the empty map leaves a dark 2 m strip along x = 0.
  // True lights that strip like the rest; the city still shows it, as before.
  litWithoutShadows: false,
  thin: true, // phones draw what is far with fewer triangles (thin.js)
  entry: { x: 3.45, z: -15.3, yaw: 0.12, pitch: 0.08 },
  start: null, // null: the engine's own value
  warmup: null,
  dust: null,
  ground: null,
  litDoors: (doors) => doors, // whose light and shadow the shader follows: 4 doors, 5 leaves at most
  landmark: () => false, // meshes drawn at any distance, by name
  shader: (source) => source,
  build: null,
  // Speed by how far the stick is pulled, up to so many times its radius. For one walking speed and a
  // button to run: pace null, reach 1.
  reach: REACH,
  pace,
  overview: null, // takes the camera over while the scene is seen from above
};

/** Replaces one piece of the shader and fails loudly if the engine's text ever changes. */
function swap(source, from, to) {
  if (source.split(from).length !== 2) throw Error("Shader text not found: " + from);
  return source.replace(from, () => to);
}

/**
 * Where the Dome of the Rock stands (OpenStreetMap), used by the building and by the shader below.
 * bearing: the way its southern door faces. apothem: centre to outer wall, for a side of 20.59 m.
 */
export const ROCK = { east: -9.9, north: 1.8, floor: 4, bearing: 171.1, side: 20.59, apothem: 20.59 / 2 / Math.tan(Math.PI / 8) };

/**
 * The Qibli mosque (OpenStreetMap): the middle of its northern front, its axis, and its inner
 * measures in its own frame, depth from the front to the south and width from the axis.
 */
export const QIBLI = { east: 13.95, north: -161.25, bearing: 170.3, half: 27.7, depth: 80.8, aisle: 6.55, dome: 68.9, ceiling: 9, nave: 15, crossing: 16 };

/** GLSL: is this point under the roof of the Dome of the Rock or of the Qibli mosque? */
function indoorsShader() {
  const f = (n) => n.toFixed(4);
  const normal = (turn) => {
    const [x, z] = bearingToDirection(ROCK.bearing + turn);
    return `vec2(${f(x)},${f(z)})`;
  };
  const axis = (bearing) => {
    const [x, z] = bearingToDirection(bearing);
    return `vec2(${f(x)},${f(z)})`;
  };
  const q = QIBLI;
  return `float underRock(vec3 p){
 vec2 d=p.xz-vec2(${f(ROCK.east)},${f(-ROCK.north)});
 return p.y>${f(ROCK.floor - 3.1)}&&dot(d,d)<87.?1.-smoothstep(${f(ROCK.floor - 1.9)},${f(ROCK.floor + 0.1)},p.y):0.;
}
bool indoors(vec3 p){
 if(p.z>${f(-q.north - 12)}){
  vec2 o=p.xz-vec2(${f(q.east)},${f(-q.north)});
  float s=dot(o,${axis(q.bearing)}),w=abs(dot(o,${axis(q.bearing - 90)}));
  if(p.y<-.1||s<.6||s>${f(q.depth - 0.7)}||w>${f(q.half - 0.8)})return false;
  if(p.y<${f(q.ceiling + 0.02)})return true;
  if(length(vec2(s-${f(q.dome)},w))<6.6&&p.y<28.6)return true;
  return s>6.7&&w<${f(q.aisle)}&&p.y<(abs(s-${f(q.dome)})<${f(q.aisle)}?${f(q.crossing + 0.02)}:${f(q.nave + 0.02)});
 }
 vec2 d=p.xz-vec2(${f(ROCK.east)},${f(-ROCK.north)});
 float y=p.y-${f(ROCK.floor)};
 if(dot(d,d)>680.)return false;
 if(y<-.1)return y>-3.1&&dot(d,d)<100.;
 if(length(vec2(length(d)/10.6,max(0.,y-19.)/11.8))<1.)return true;
 vec2 a=abs(vec2(dot(d,${normal(0)}),dot(d,${normal(90)})));
 return y<9.35&&max(max(a.x,a.y),(a.x+a.y)*.70711)<${f(ROCK.apothem - 1.1)};
}
`;
}

// In the southern courtyard, looking north over the stairs at the Dome of the Rock.
const AQSA_START = { x: 7, z: 94, yaw: bearingToYaw(-10), pitch: 0.1 };

/** The Dome of the Rock and al-Aqsa. Origin: 31.7780 N, 35.2354 E; metres. */
const AQSA = {
  ...CITY,
  id: "aqsa",
  title: "قبة الصخرة والمسجد الأقصى",
  // In small letters at the foot of the first screen; the licence of the map asks for it.
  credit: { words: "مواقع مباني الحرم القدسي من بيانات © OpenStreetMap", href: "https://www.openstreetmap.org/copyright" },
  titleLines: ["قبة الصخرة", "والمسجد الأقصى"], // one under the other where the screen is narrow
  place: "المشهد",
  sounds: "أصوات المشهد",
  isHeard: (file) => !file.startsWith("loop_water"), // no water here
  halaqat: false,
  bakedLight: false,
  fountain: false,
  walkLimit: 300,
  safeLimit: 298,
  mobileHorizon: 300,
  cameraFar: 2600,
  shadow: { size: 620, center: [0, 5, 0], distance: 340, far: 700 },
  litWithoutShadows: true,
  thin: false, // its shapes were made for phones
  entry: AQSA_START,
  start: AQSA_START,
  warmup: [[AQSA_START.x, 1.65, AQSA_START.z, AQSA_START.yaw]],
  dust: [],
  landmark: (name) => name.startsWith("horizon|"),
  ground: () => 0, // replaced by the real heights when the scene is built
  // Leave out what is tied to places in the city: the light fields, the hall and the wet street.
  shader(source) {
    // Clear air: the haze thickens slowly, so that the hills a kilometre away can still be seen.
    let s = swap(source, "float amount=1.-exp(-max(.0,dist-1.)", "dist=80.*(1.-exp(-dist/270.));\n float amount=1.-exp(-max(.0,dist-1.)");
    s = swap(s, "vec4 probe(vec3 p){", "vec4 probe(vec3 p){\n return indoors(p)?vec4(.78,.7,.92,0.):vec4(.77,.85,.85,0.);");
    // Phones draw no shadows, so the roof has to be told to stop the sun.
    s = swap(s, "float visibility(", indoorsShader() + "float visibility(");
    s = swap(s, " float bias=.008+.021*(1.-max(0.,dot(N,L)));", " if(uQuality<1&&indoors(P))return 0.;\n float bias=.008+.021*(1.-max(0.,dot(N,L)));");
    // Night: an even warm glow under the two roofs in place of more real lamps, one line for a phone.
    // There is less haze under a roof as well.
    // The phone tier's picture cannot hold values above 1: sunlit stone would be cut to flat white.
    s = swap(s, " outColor=vec4(fogged(max(lit*(1.-contact*.27)", " if(uLantern>.0001&&indoors(P)){lit+=diffuse*vec3(.25,.15,.075)*uLantern*(1.1-.35*N.y);}\n if(indoors(P))dist*=.4;\n lit=mix(lit,lit*.42+diffuse*vec3(.2,.13,.07),underRock(P));\n if(uQuality<1){lit*=.8;float peak=max(lit.r,max(lit.g,lit.b));if(peak>.5)lit*=(1.-.5*exp(1.-2.*peak))/peak;}\n outColor=vec4(fogged(max(lit*(1.-contact*.27)");
    s = swap(s, "vec3 solarBounce(vec3 P,vec3 N){", "vec3 solarBounce(vec3 P,vec3 N){\n return vec3(0.);");
    return swap(s, "if(paved&&N.y>.64&&", "if(false&&N.y>.64&&");
  },
  // Downloaded only when this scene is opened.
  async build(kit) {
    const [{ addBirds, buildAqsa, groundHeight, nearestDoors, sceneSounds, surfaceAt }, view, places, air] = await Promise.all([import("./aqsa.js"), import("./overview.js"), import("./places.js"), import("./flight.js")]);
    AQSA.overview = (camera, player) => {
      air.flight(camera, player);
      const light = view.overview(camera, player);
      places.showPlace(player, Boolean(light));
      return light;
    };
    view.addOverviewButtons();
    air.addFlightButtons();
    AQSA.pace = (push, stick, sprint, visitor) => air.airspeed(push, stick, sprint, visitor) ?? pace(push, stick, sprint);
    places.addPlaceCard();
    AQSA.ground = groundHeight;
    AQSA.surface = surfaceAt;
    AQSA.litDoors = nearestDoors;
    sceneSounds(kit.audio, air.rush);
    // The engine calls this every frame of the walk.
    const birds = addBirds();
    const listen = kit.audio.update;
    kit.audio.update = (seconds, visitor, renderer, place) => {
      listen(seconds, visitor, renderer, place);
      birds.update(seconds, visitor, renderer, air.ownBird(seconds), kit.audio);
    };
    return buildAqsa(kit);
  },
};

const SCENES = { city: CITY, aqsa: AQSA };

/** The scene named in the address (Play.html?scene=aqsa); anything else is the city. */
export function sceneFor(search) {
  const id = new URLSearchParams(search).get("scene");
  return Object.hasOwn(SCENES, id ?? "") ? SCENES[id] : CITY;
}

export const SC = sceneFor(typeof location === "undefined" ? "" : location.search);

/** The app shows the city in a frame of its own: the interface is dark when the app is. */
export function followAppTheme(root = document.documentElement, app = window.parent) {
  let dark = false;
  try {
    dark = app !== window && app.document.documentElement.classList.contains("dark");
  } catch {} // shown by another site
  root.classList.toggle("dark", dark);
}
if (typeof document !== "undefined" && document.documentElement?.classList) followAppTheme();

/** Play.html is written for the city; the other scenes only change its words. */
export function applySceneText(scene = SC) {
  // The button to run gives way to the rim of the stick (style.css).
  if (scene.pace) document.documentElement.classList.add("analog-stick");
  if (scene.id === "city") return;
  document.title = scene.title;
  // The styles of a long title are in style.css.
  document.documentElement.classList.add("long-title");
  for (const h of document.querySelectorAll(".brand-title h1")) {
    const lines = scene.titleLines.map((words) => Object.assign(document.createElement("span"), { textContent: words }));
    h.replaceChildren(lines[0], " ", lines[1]);
  }
  const text = (selector, value) => {
    const el = document.querySelector(selector);
    if (el) el.textContent = value;
  };
  document.querySelector("#city")?.setAttribute("aria-label", scene.title);
  text("#stage", "نُهيّئ المشهد");
  text("#reset .words", "العودة إلى نقطة البداية");
  text("#portrait-rotate p", "يرجى تدوير الهاتف للوضع الأفقي لمشاهدة المكان");
  text('label[for="amb"]', scene.sounds);
  document.querySelector("#start")?.append(Object.assign(document.createElement("a"), { id: "credit", textContent: scene.credit.words, href: scene.credit.href, target: "_blank", rel: "noopener noreferrer" }));
}
