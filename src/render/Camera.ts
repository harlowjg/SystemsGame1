import type { Vec2 } from '../core/types';

export class Camera {
  x = 0; // world-space point at the center of the screen
  y = 0;
  scale = 1;

  worldToScreen(p: Vec2, canvasW: number, canvasH: number): Vec2 {
    return {
      x: (p.x - this.x) * this.scale + canvasW / 2,
      y: (p.y - this.y) * this.scale + canvasH / 2,
    };
  }

  screenToWorld(p: Vec2, canvasW: number, canvasH: number): Vec2 {
    return {
      x: (p.x - canvasW / 2) / this.scale + this.x,
      y: (p.y - canvasH / 2) / this.scale + this.y,
    };
  }

  pan(dxScreen: number, dyScreen: number) {
    this.x -= dxScreen / this.scale;
    this.y -= dyScreen / this.scale;
  }

  zoomAt(focusScreen: Vec2, canvasW: number, canvasH: number, factor: number) {
    const before = this.screenToWorld(focusScreen, canvasW, canvasH);
    this.scale = Math.max(0.25, Math.min(2.5, this.scale * factor));
    const after = this.screenToWorld(focusScreen, canvasW, canvasH);
    this.x -= after.x - before.x;
    this.y -= after.y - before.y;
  }
}
