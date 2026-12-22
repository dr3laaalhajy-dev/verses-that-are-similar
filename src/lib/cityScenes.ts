/** The 3D scenes offered when the player enters the city, and the page each one opens. */
export type CitySceneId = 'city' | 'aqsa';

export interface CityScene {
  id: CitySceneId;
  title: string;
  sub: string;
  /** A view taken inside the scene itself, and the part of it that must stay in sight when it is cropped. */
  image: string;
  focus: string;
  /** The page opened in the iframe. Both scenes share one engine and its quality tiers. */
  src: string;
  frameTitle: string;
}

export const CITY_SCENES: readonly CityScene[] = [
  {
    id: 'city',
    title: 'مدينة متين',
    sub: 'تجوّل في أزقة المدينة وبيوتها ومسجدها، وانضم إلى حلقات القرآن',
    image: '/city/matin.webp',
    focus: '52% 12%',
    src: '/durub-al-fajr/Play.html',
    frameTitle: 'مدينة متين — استكشاف المدينة ثلاثية الأبعاد',
  },
  {
    id: 'aqsa',
    title: 'قبة الصخرة والمسجد الأقصى',
    sub: 'تجوّل بهدوء في ساحات الحرم القدسي الشريف ومعالمه',
    image: '/city/aqsa.webp',
    focus: '52% 66%',
    src: '/durub-al-fajr/Play.html?scene=aqsa',
    frameTitle: 'قبة الصخرة والمسجد الأقصى — مشهد ثلاثي الأبعاد',
  },
];

export function cityScene(id: CitySceneId): CityScene {
  return CITY_SCENES.find((scene) => scene.id === id) ?? CITY_SCENES[0];
}
