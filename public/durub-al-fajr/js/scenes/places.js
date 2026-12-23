// What the visitor stands beside: a button with the name of the place, and a card about it.
//
// The words are checked against at least one source each; what the sources disagree on is left out
// (who built the Dome of the Chain and when, how many steps lead to the cave, how old Bab al-Rahma is).
//   Dome of the Rock, Dome of the Chain, cave, arcades: Wikipedia; Al Jazeera's encyclopedia
//   Qibli mosque, minbar (Nur al-Din, Saladin, the fire of 1969, the copy of 2007): Al Jazeera's
//     encyclopedia ("Al-Aqsa Mosque", "The two minbars of al-Aqsa"); Wikipedia
//   minarets: Al Jazeera's encyclopedia ("The minarets of al-Aqsa")
//   Bab al-Rahma (prayer hall opened again in February 2019): Al Jazeera
import { QIBLI, ROCK } from "./settings.js";
import { CHAIN } from "./aqsa/dome-of-the-chain.js";
import { GATES } from "./aqsa/gates.js";
import { MINARETS } from "./aqsa/minarets.js";
import { ARCADES } from "./aqsa/plan.js";

const RAD = Math.PI / 180;
/** Within a circle around any of the points. All of these return how many metres are left; below 0 is outside. */
const around = (points, radius) => (east, north) => radius - Math.min(...points.map(([x, y]) => Math.hypot(east - x, north - y)));
const [SIN, COS] = [Math.sin(QIBLI.bearing * RAD), Math.cos(QIBLI.bearing * RAD)];
/** Within a part of the Qibli mosque: depth from its northern front, and width to each side of its axis. */
const inQibli = (from, to, half) => (east, north) => {
  const [dx, dy] = [east - QIBLI.east, north - QIBLI.north];
  const depth = dx * SIN + dy * COS;
  return Math.min(depth - from, to - depth, half - Math.abs(dy * SIN - dx * COS));
};
const rock = (radius) => around([[ROCK.east, ROCK.north]], radius);
const minaret = (id) => around([MINARETS.find((it) => it.id === id).at], 20);
const MAMLUK = "العهد المملوكي";

/** Where two overlap, the first one is named. */
export const PLACES = [
  {
    id: "cave", name: "المغارة تحت الصخرة",
    within: (east, north, y) => (y < ROCK.floor - 1 ? rock(ROCK.apothem)(east, north) : -1),
    text: "مغارة صغيرة تحت الصخرة المشرفة، يُنزل إليها بدرج عند الزاوية الجنوبية الشرقية للصخرة. وفي سقفها فتحة مستديرة تصل إلى أعلى الصخرة.",
    facts: ["تحت قبة الصخرة"],
  },
  {
    id: "chain", name: "قبة السلسلة",
    within: around([[CHAIN.east, CHAIN.north]], 11),
    text: "قبة صغيرة شرقي قبة الصخرة، مفتوحة الجوانب بلا أبواب. تقوم على 17 عموداً في دائرتين، وهي من أقدم المباني الباقية في المسجد الأقصى.",
    facts: ["العهد الأموي", "17 عموداً"],
  },
  {
    id: "arcades", name: "البوائك",
    within: around(ARCADES.map(({ at }) => at), 9),
    text: "ثماني بوائك من الأقواس، تقف كل واحدة عند أعلى درج يصعد إلى صحن قبة الصخرة. ويسميها الناس أيضاً القناطر والموازين.",
    facts: ["8 بوائك"],
  },
  {
    id: "rock", name: "قبة الصخرة",
    within: rock(ROCK.apothem + 30),
    text: "بناها الخليفة الأموي عبد الملك بن مروان، واكتمل بناؤها سنة 72 للهجرة. بناء مثمّن له أربعة أبواب، وفي وسطه الصخرة المشرفة تحت القبة الذهبية.",
    facts: ["سنة 72 هـ", "العهد الأموي"],
  },
  {
    id: "minbar", name: "المحراب والمنبر",
    within: inQibli(64, QIBLI.depth, 11),
    text: "أمر نور الدين زنكي بصنع المنبر في حلب، ونقله صلاح الدين إلى هنا بعد فتح القدس. احترق المنبر سنة 1969م، ثم وُضع مكانه سنة 2007م منبر جديد على صورته.",
    facts: ["فتح القدس 583 هـ"],
  },
  {
    id: "qibli", name: "المصلى القبلي",
    within: inQibli(-28, QIBLI.depth, QIBLI.half + 8),
    text: "المصلى الجامع في جنوب المسجد الأقصى، وأتمّ بناءه الخليفة الوليد بن عبد الملك. والمسجد الأقصى ليس هذا المبنى وحده، بل كل ما داخل السور من ساحات ومصليات وقباب.",
    facts: ["العهد الأموي"],
  },
  {
    id: "ghawanima", name: "مئذنة باب الغوانمة", within: minaret("ghawanima"),
    text: "أعلى مآذن المسجد الأقصى الأربع. تقف في الركن الشمالي الغربي، وهي أكثرها زخرفة.",
    facts: [MAMLUK, "38.5 متراً"],
  },
  {
    id: "silsila", name: "مئذنة باب السلسلة", within: minaret("silsila"),
    text: "تقف على الجهة الغربية من المسجد. ظل المؤذنون يرفعون منها الأذان كل يوم إلى أن استُعملت مكبرات الصوت.",
    facts: [MAMLUK, "35 متراً"],
  },
  {
    id: "asbat", name: "مئذنة باب الأسباط", within: minaret("asbat"),
    text: "المئذنة الوحيدة المستديرة بين مآذن المسجد الأقصى الأربع، وتقف على الجهة الشمالية. أُعيد بناؤها في العهد العثماني.",
    facts: [MAMLUK, "28.5 متراً"],
  },
  {
    id: "fakhriyya", name: "المئذنة الفخرية", within: minaret("fakhriyya"),
    text: "أصغر مآذن المسجد الأقصى الأربع، وتقف في الركن الجنوبي الغربي قرب المصلى القبلي.",
    facts: [MAMLUK, "23.5 متراً"],
  },
  {
    id: "rahma", name: "باب الرحمة",
    within: around([GATES.find((it) => it.id === "rahma").point], 20),
    text: "باب قديم مغلق في السور الشرقي للمسجد الأقصى، له مدخلان: باب الرحمة وباب التوبة. وفي مبناه مصلى أعاد المصلّون فتحه سنة 2019م.",
    facts: ["السور الشرقي"],
  },
];

const LINGER = 2; // metres one may step out before the place is left: no flicker on its edge
/** The place at a point of the ground (x east, z south, y up), or null. */
export function placeAt({ x, y, z }, current = null) {
  if (current && current.within(x, -z, y) > -LINGER && !PLACES.slice(0, PLACES.indexOf(current)).some((it) => it.within(x, -z, y) > 0)) return current;
  return PLACES.find((it) => it.within(x, -z, y) > 0) ?? null;
}

const svg = (paths) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
let ui = null;
let here = null;
let open = false;
let seen = false;

function draw() {
  ui.root.hidden = !seen || !here;
  if (!here) return;
  ui.name.textContent = `تعرّف على: ${here.name}`;
  ui.button.hidden = open;
  ui.card.hidden = !open;
  if (!open || ui.card.dataset.place === here.id) return;
  ui.card.dataset.place = here.id;
  ui.title.textContent = here.name;
  ui.text.textContent = here.text;
  ui.facts.replaceChildren(...here.facts.map((fact) => Object.assign(document.createElement("span"), { textContent: fact })));
}

/** Called every frame: shows the button beside a place, and puts the card away when one walks off. */
export function showPlace(player, fromAbove) {
  if (!ui) return;
  const visible = !fromAbove && !ui.game.hidden;
  const now = visible ? placeAt(player, here) : here;
  if (visible === seen && now === here) return;
  if (now !== here) open = false;
  [seen, here] = [visible, now];
  draw();
}

export function addPlaceCard() {
  const root = document.createElement("div");
  root.id = "place";
  root.hidden = true;
  root.innerHTML = `<button id="place-button" type="button"><i class="tile green">${svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.6v.1"/>')}</i><span></span><kbd>F</kbd></button>
<section id="place-card" aria-live="polite" hidden><header><i class="tile amber">${svg('<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0113 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>')}</i><h3></h3><button type="button" aria-label="إغلاق">${svg('<path d="M6 6l12 12M18 6L6 18"/>')}<kbd>F</kbd></button></header><p></p><div></div></section>`;
  document.body.append(root);
  const find = (selector) => root.querySelector(selector);
  ui = {
    root, game: document.querySelector("#game"),
    button: find("#place-button"), name: find("#place-button span"),
    card: find("#place-card"), title: find("h3"), text: find("p"), facts: find("section > div"),
  };
  const set = (value) => {
    open = value;
    draw();
  };
  ui.button.addEventListener("click", () => set(true));
  find("header button").addEventListener("click", () => set(false));
  addEventListener("keydown", (e) => {
    if (e.code === "KeyF" && !e.repeat && !e.altKey && !e.ctrlKey && !e.metaKey && seen && here) set(!open);
  });
  document.querySelector("#pause .help .look")?.insertAdjacentHTML("beforebegin", "<span><kbd>F</kbd> تعرّف على المكان</span>");
}
