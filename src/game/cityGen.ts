import { MAP_COLS, MAP_ROWS, TILE_SIZE } from './constants';
import type {
  Barrel,
  Building,
  CityMap,
  DistrictId,
  GangId,
  Payphone,
  Pickup,
  SprayShop,
  StreetLamp,
  TileType
} from './types';

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function getDistrictAt(x: number, y: number): DistrictId {
  const gx = x / TILE_SIZE;
  const gy = y / TILE_SIZE;
  if (gx >= 13 && gx <= 21 && gy >= 13 && gy <= 21) return 'central';
  if (gy >= 20) return 'loonies';
  if (gx < 17) return 'yakuza';
  return 'zaibatsu';
}

const NEON_SIGNS: Record<DistrictId, string[]> = {
  yakuza: ['YAKUZA', 'SUSHI 24H', 'CYBER SPA', 'MIARA AUTO', 'K-NEON FM', 'ARCADE 99'],
  zaibatsu: ['ZAIBATSU', 'Z-CORP', 'MEGA BANK', 'HEAD RADIO', 'APEX TOWER', 'OMNI LABS'],
  loonies: ['LOONIES', 'ASYLUM', 'DOCKS BAR', 'NITRO KING', 'SCRAPYARD', 'HOTWIRE'],
  central: ['ANYWHERE', 'NEON PLAZA', 'CLUB ZERO', 'HOTEL 2000', 'METRO HUB', 'MAX PAYNT']
};

export function generateCity(): CityMap {
  const rand = seededRand(20261999);
  const cols = MAP_COLS;
  const rows = MAP_ROWS;
  const tiles: TileType[][] = Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => 'building' as TileType)
  );

  // Define major road grid:
  // Outer 2-tile-wide expressway ring at indices 2..3 and 30..31
  // Interior 2-tile-wide avenues at 9..10, 16..17, 23..24
  const isRoadIndex = (i: number) =>
    i === 2 ||
    i === 3 ||
    i === 9 ||
    i === 10 ||
    i === 16 ||
    i === 17 ||
    i === 23 ||
    i === 24 ||
    i === 30 ||
    i === 31;

  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      if (gx === 0 || gy === 0 || gx === cols - 1 || gy === rows - 1) {
        tiles[gy][gx] = 'building';
        continue;
      }
      if (isRoadIndex(gx) || isRoadIndex(gy)) {
        tiles[gy][gx] = 'road';
      }
    }
  }

  // Central Neon Plaza Park in block (11..15, 11..15) and (18..22, 18..22)
  // Make the center-left block (11..15, 11..15) a lush cyber-park with fountain & open walkways
  for (let gy = 11; gy <= 15; gy++) {
    for (let gx = 11; gx <= 15; gx++) {
      tiles[gy][gx] = 'park';
    }
  }

  // Add a few fun cut-through alleys in large blocks for thrilling foot/small-car escapes
  const alleyCoords: [number, number][] = [
    [6, 6], [6, 7], [6, 8],
    [13, 6], [13, 7], [13, 8],
    [20, 6], [20, 7], [20, 8],
    [27, 13], [27, 14], [27, 15],
    [6, 20], [6, 21], [6, 22],
    [13, 27], [14, 27], [15, 27],
    [20, 27], [21, 27], [22, 27]
  ];
  for (const [gx, gy] of alleyCoords) {
    if (tiles[gy][gx] === 'building') {
      tiles[gy][gx] = 'alley';
    }
  }

  // Place sidewalks around roads so buildings never touch asphalt directly
  for (let gy = 1; gy < rows - 1; gy++) {
    for (let gx = 1; gx < cols - 1; gx++) {
      if (tiles[gy][gx] !== 'building') continue;
      let touchesRoad = false;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (tiles[gy + dy]?.[gx + dx] === 'road') {
            touchesRoad = true;
            break;
          }
        }
        if (touchesRoad) break;
      }
      if (touchesRoad) {
        tiles[gy][gx] = 'sidewalk';
      }
    }
  }

  // Carve 2 drive-in MAX PAYNT Spray Shops right off major avenues!
  const sprayShops: SprayShop[] = [];
  const sprayDefs = [
    { gx: 11, gy: 18, w: 2, h: 2, name: 'MAX PAYNT CENTRAL' },
    { gx: 25, gy: 11, w: 2, h: 2, name: 'MAX PAYNT EAST' }
  ];
  sprayDefs.forEach((def, idx) => {
    for (let dy = 0; dy < def.h; dy++) {
      for (let dx = 0; dx < def.w; dx++) {
        tiles[def.gy + dy][def.gx + dx] = 'spray';
      }
    }
    // Clear sidewalk apron directly adjacent to road so you can drive straight in
    if (def.gy === 18) {
      tiles[18][10] = 'road';
      tiles[19][10] = 'road';
    }
    sprayShops.push({
      id: idx + 1,
      x: def.gx * TILE_SIZE,
      y: def.gy * TILE_SIZE,
      w: def.w * TILE_SIZE,
      h: def.h * TILE_SIZE,
      name: def.name,
      cooldown: 0
    });
  });

  // Group remaining 'building' tiles into clean multi-tile 2.5D skyscrapers
  const visited = Array.from({ length: rows }, () => Array(cols).fill(false));
  const buildings: Building[] = [];
  let bId = 1;

  const paletteByDistrict: Record<
    DistrictId,
    { roofs: string[]; walls: string[]; shades: string[]; neons: string[] }
  > = {
    yakuza: {
      roofs: ['#152436', '#172b40', '#12202f'],
      walls: ['#1f3650', '#1b2e44', '#233b56'],
      shades: ['#101c2b', '#0d1724'],
      neons: ['#22e5ff', '#00f5a0', '#38bdf8']
    },
    zaibatsu: {
      roofs: ['#241e2f', '#2a2233', '#1e1b2c'],
      walls: ['#362d47', '#3f314d', '#2f2942'],
      shades: ['#181424', '#141020'],
      neons: ['#ffb82e', '#fb923c', '#facc15']
    },
    loonies: {
      roofs: ['#2b1826', '#26172a', '#211520'],
      walls: ['#3f2238', '#381e3f', '#452430'],
      shades: ['#1b0e18', '#150b14'],
      neons: ['#ff3b9a', '#f43f5e', '#c084fc']
    },
    central: {
      roofs: ['#1d2436', '#21273b', '#1a1f30'],
      walls: ['#2c3550', '#313a58', '#273049'],
      shades: ['#121726', '#0e1320'],
      neons: ['#22e5ff', '#ff3b9a', '#ffb82e']
    }
  };

  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      if (tiles[gy][gx] !== 'building' || visited[gy][gx]) continue;
      const isBorder = gx === 0 || gy === 0 || gx === cols - 1 || gy === rows - 1;

      let gw = 1;
      let gh = 1;
      if (!isBorder) {
        const maxW = rand() > 0.35 ? 3 : 2;
        const maxH = rand() > 0.35 ? 3 : 2;
        while (
          gw < maxW &&
          gx + gw < cols - 1 &&
          tiles[gy][gx + gw] === 'building' &&
          !visited[gy][gx + gw]
        ) {
          gw++;
        }
        outer: while (gh < maxH && gy + gh < rows - 1) {
          for (let dx = 0; dx < gw; dx++) {
            if (tiles[gy + gh][gx + dx] !== 'building' || visited[gy + gh][gx + dx]) {
              break outer;
            }
          }
          gh++;
        }
      }

      for (let dy = 0; dy < gh; dy++) {
        for (let dx = 0; dx < gw; dx++) {
          visited[gy + dy][gx + dx] = true;
        }
      }

      const cx = (gx + gw * 0.5) * TILE_SIZE;
      const cy = (gy + gh * 0.5) * TILE_SIZE;
      const district = getDistrictAt(cx, cy);
      const pal = paletteByDistrict[district];
      const signs = NEON_SIGNS[district];
      const hasSign = !isBorder && gw >= 2 && rand() < 0.62;

      buildings.push({
        id: bId++,
        gx,
        gy,
        gw,
        gh,
        x: gx * TILE_SIZE,
        y: gy * TILE_SIZE,
        w: gw * TILE_SIZE,
        h: gh * TILE_SIZE,
        height: isBorder ? 0.16 : 0.14 + rand() * 0.18,
        roofColor: pal.roofs[Math.floor(rand() * pal.roofs.length)],
        wallColor: pal.walls[Math.floor(rand() * pal.walls.length)],
        wallShade: pal.shades[Math.floor(rand() * pal.shades.length)],
        neonColor: pal.neons[Math.floor(rand() * pal.neons.length)],
        neonSign: hasSign ? signs[Math.floor(rand() * signs.length)] : undefined,
        district,
        hasHelipad: !isBorder && gw >= 2 && gh >= 2 && rand() < 0.22,
        hasAcUnits: !isBorder && rand() < 0.65,
        windowSeed: Math.floor(rand() * 10000)
      });
    }
  }

  // Collect road & sidewalk tile lists for clean spawning
  const roadTiles: { gx: number; gy: number }[] = [];
  const sidewalkTiles: { gx: number; gy: number }[] = [];
  const lamps: StreetLamp[] = [];

  for (let gy = 1; gy < rows - 1; gy++) {
    for (let gx = 1; gx < cols - 1; gx++) {
      if (tiles[gy][gx] === 'road') {
        roadTiles.push({ gx, gy });
      } else if (tiles[gy][gx] === 'sidewalk') {
        sidewalkTiles.push({ gx, gy });
        // Place streetlamps at road corners / every 4th sidewalk tile
        if ((gx + gy) % 4 === 0) {
          const dist = getDistrictAt((gx + 0.5) * TILE_SIZE, (gy + 0.5) * TILE_SIZE);
          lamps.push({
            x: (gx + 0.5) * TILE_SIZE,
            y: (gy + 0.5) * TILE_SIZE,
            color:
              dist === 'yakuza'
                ? '#22e5ff'
                : dist === 'zaibatsu'
                  ? '#ffb82e'
                  : dist === 'loonies'
                    ? '#ff3b9a'
                    : '#fde68a'
          });
        }
      }
    }
  }

  // 6 Payphones (2 per gang) placed prominently on sidewalks right near avenues!
  const payphoneDefs: { gx: number; gy: number; gang: GangId; label: string }[] = [
    { gx: 15, gy: 15, gang: 'yakuza', label: 'YAKUZA JOB LINE' },
    { gx: 8, gy: 8, gang: 'yakuza', label: 'WATERFRONT PAYPHONE' },
    { gx: 18, gy: 15, gang: 'zaibatsu', label: 'ZAIBATSU DIRECT' },
    { gx: 22, gy: 8, gang: 'zaibatsu', label: 'Z-CORP HOTLINE' },
    { gx: 15, gy: 22, gang: 'loonies', label: 'LOONIES PAYPHONE' },
    { gx: 25, gy: 25, gang: 'loonies', label: 'DOCKS PAYPHONE' }
  ];

  const payphones: Payphone[] = payphoneDefs.map((p, idx) => ({
    id: idx + 1,
    x: (p.gx + 0.5) * TILE_SIZE,
    y: (p.gy + 0.5) * TILE_SIZE,
    gang: p.gang,
    ringing: true,
    cooldown: 0,
    label: p.label
  }));

  // Weapon, Health, Armor & Cash pickups placed in parks, alleys, and plazas
  const pickupDefs: { gx: number; gy: number; kind: Pickup['kind']; amount: number }[] = [
    { gx: 13, gy: 13, kind: 'uzi', amount: 80 },
    { gx: 12, gy: 14, kind: 'armor', amount: 50 },
    { gx: 14, gy: 12, kind: 'health', amount: 50 },
    { gx: 18, gy: 18, kind: 'shotgun', amount: 24 },
    { gx: 8, gy: 15, kind: 'uzi', amount: 80 },
    { gx: 25, gy: 15, kind: 'rocket', amount: 8 },
    { gx: 6, gy: 7, kind: 'rocket', amount: 6 },
    { gx: 20, gy: 7, kind: 'shotgun', amount: 24 },
    { gx: 13, gy: 7, kind: 'armor', amount: 60 },
    { gx: 14, gy: 27, kind: 'uzi', amount: 90 },
    { gx: 21, gy: 27, kind: 'rocket', amount: 8 },
    { gx: 6, gy: 21, kind: 'health', amount: 60 },
    { gx: 27, gy: 14, kind: 'armor', amount: 60 },
    { gx: 22, gy: 22, kind: 'shotgun', amount: 24 },
    { gx: 11, gy: 25, kind: 'health', amount: 50 },
    { gx: 28, gy: 28, kind: 'rocket', amount: 8 }
  ];

  const pickups: Pickup[] = pickupDefs.map((p, idx) => ({
    id: idx + 1,
    x: (p.gx + 0.5) * TILE_SIZE,
    y: (p.gy + 0.5) * TILE_SIZE,
    kind: p.kind,
    amount: p.amount,
    active: true,
    respawnTimer: 0
  }));

  // Explosive red hazard barrels scattered at fun alley/dock corners
  const barrelCoords: [number, number][] = [
    [11.4, 11.4], [11.7, 11.4],
    [15.6, 11.4], [18.4, 15.6],
    [8.6, 11.5], [8.6, 11.8],
    [22.4, 15.5], [22.4, 15.8],
    [15.5, 22.4], [15.8, 22.4],
    [25.4, 22.5], [25.7, 22.5],
    [11.4, 25.5], [18.5, 25.5]
  ];
  const barrels: Barrel[] = barrelCoords.map(([gx, gy], idx) => ({
    id: idx + 1,
    x: gx * TILE_SIZE,
    y: gy * TILE_SIZE,
    hp: 30,
    exploded: false,
    respawnTimer: 0
  }));

  // Player spawns right at the Central Neon Plaza intersection — immediately sees a ringing payphone, a parked Miara GT, traffic, and neon towers!
  const spawnPoint = {
    x: 15.5 * TILE_SIZE,
    y: 16.0 * TILE_SIZE
  };

  return {
    cols,
    rows,
    tileSize: TILE_SIZE,
    width: cols * TILE_SIZE,
    height: rows * TILE_SIZE,
    tiles,
    buildings,
    sprayShops,
    payphones,
    pickups,
    barrels,
    lamps,
    roadTiles,
    sidewalkTiles,
    spawnPoint
  };
}

export function isSolidTile(map: CityMap, x: number, y: number): boolean {
  const gx = Math.floor(x / map.tileSize);
  const gy = Math.floor(y / map.tileSize);
  if (gx < 0 || gy < 0 || gx >= map.cols || gy >= map.rows) return true;
  return map.tiles[gy][gx] === 'building';
}
