export interface DraftPlace {
  id: string;
  name: string;
}

export interface DraftLink {
  a: string;
  b: string;
}

export interface DraftPin {
  id: string;
  x: number;
  y: number;
  label: string;
}

/** Place linked places nearer each other. Coordinates stay inside the page. */
export function draftPins(places: DraftPlace[], links: DraftLink[]): DraftPin[] {
  const count = places.length;
  if (count === 0) return [];
  const points = places.map((place, index) => {
    const angle = (Math.PI * 2 * index) / count - Math.PI / 2;
    return {
      id: place.id,
      label: place.name,
      x: 0.5 + Math.cos(angle) * 0.32,
      y: 0.5 + Math.sin(angle) * 0.32,
    };
  });
  const byId = new Map(points.map((point) => [point.id, point]));
  for (let step = 0; step < 24; step += 1) {
    for (const link of links) {
      const left = byId.get(link.a);
      const right = byId.get(link.b);
      if (!left || !right) continue;
      const dx = (right.x - left.x) * 0.08;
      const dy = (right.y - left.y) * 0.08;
      left.x += dx;
      left.y += dy;
      right.x -= dx;
      right.y -= dy;
    }
    for (const point of points) {
      point.x = Math.min(0.9, Math.max(0.1, point.x));
      point.y = Math.min(0.9, Math.max(0.1, point.y));
    }
  }
  return points.map((point) => ({ id: point.id, x: point.x, y: point.y, label: point.label }));
}

export function draftMapSvg(pins: DraftPin[]): string {
  const blobs = pins
    .map((pin, index) => {
      const cx = Math.round(pin.x * 1000);
      const cy = Math.round(pin.y * 700);
      const radius = 70 + (index % 3) * 18;
      return `<ellipse cx="${cx}" cy="${cy}" rx="${radius + 30}" ry="${radius}" fill="#d7c4a4" opacity="0.85"/>`;
    })
    .join("");
  const labels = pins
    .map((pin) => {
      const x = Math.round(pin.x * 1000);
      const y = Math.round(pin.y * 700);
      const safe = pin.label.replace(/[&<>"]/g, "");
      return `<circle cx="${x}" cy="${y}" r="6" fill="#8d4e34"/><text x="${x + 10}" y="${y - 10}" font-family="Palatino, serif" font-size="22" fill="#2a2420">${safe}</text>`;
    })
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 700"><rect width="1000" height="700" fill="#efe4d2"/>${blobs}${labels}</svg>`;
}
