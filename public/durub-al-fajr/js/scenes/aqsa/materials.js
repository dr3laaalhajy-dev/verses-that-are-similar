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
    light: material(13, 0xd6cbb4, 1.6, 0.7),
    rose: material(13, 0xb08d78, 1.6, 0.75),
    marble: material(13, 0xd9d4c8, 1.9, 0.42),
  };
}
