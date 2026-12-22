// Colours of the compound over the textures the city already uses; nothing new is downloaded.
// The two lattice textures (24 and 26) are left out on purpose: some of their cells have six
// sides. The tile texture (19) is built on the octagon and the eight-pointed star.
export function materials(material, kinds) {
  return {
    paving: material(5, 0xa39580, 2.58, 0.85, 0, kinds.paving),
    slabs: material(14, 0xb8ad98, 3.4, 0.78, 0, kinds.paving),
    tread: material(14, 0xc2b7a0, 3.4, 0.8),
    riser: material(14, 0x9c917c, 3.4, 0.85),
    retaining: material(4, 0xb5a88c, 2.6, 0.9),
    rampart: material(4, 0xad9f83, 3.2, 0.9),
    coping: material(13, 0xc8bca4, 2.2, 0.8),
    ashlar: material(14, 0xc9bb9d, 2.9, 0.8),
    honey: material(14, 0xdfd2b6, 2.9, 0.8),
    light: material(13, 0xd6cbb4, 1.6, 0.7),
    rose: material(13, 0xb08d78, 1.6, 0.75),
    marble: material(13, 0xd9d4c8, 1.9, 0.42),
    veined: material(14, 0xdcd8cf, 2.4, 0.45),
    tile: material(19, 0xa9c9ff, 2.9, 0.36),
    tileFine: material(19, 0xa9c9ff, 1.5, 0.36),
    blue: material(25, 0x2c5c9c, 1.8, 0.34),
    deepBlue: material(25, 0x17305e, 1.8, 0.34),
    white: material(1, 0xe9e4d6, 2, 0.5),
    glass: material(1, 0x1c2a3d, 2, 0.25),
    daylight: material(1, 0xffffff, 2, 0.6),
    lead: material(1, 0x868c91, 2.4, 0.46, 0.35),
    gold: material(1, 0xffca4c, 5, 0.3, 0.66, kinds.metal),
    gilt: material(13, 0xd9a441, 1.2, 0.42, 0.7, kinds.metal),
    mosaic: material(25, 0x9c8238, 1.1, 0.4, 0.25),
    mosaicGreen: material(25, 0x2f6a58, 1.1, 0.4),
    crimson: material(13, 0x7c2a22, 2, 0.7),
    timber: material(9, 0x7a4f30, 1.9, 0.6, 0, kinds.wood),
    carpet: material(11, 0xa52d27, 0.9, 0.95, 0, kinds.carpet),
    carpetLine: material(11, 0xd8b978, 0.9, 0.95, 0, kinds.carpet),
    rock: material(0, 0x9c9483, 3.4, 0.95),
    glow: material(13, 0xffe2b0, 0.6, 0.35, 0, kinds.glow),
  };
}
