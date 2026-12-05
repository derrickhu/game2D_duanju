import * as PIXI from 'pixi.js';
import { Game } from './Game';
import { ToastManager } from './ToastManager';
import { TweenManager } from './TweenManager';

class OverlayManagerClass {
  private _container: PIXI.Container | null = null;
  private _afterBringToFront: (() => void) | null = null;
  private readonly _opaquePanels = new Set<PIXI.DisplayObject>();
  private _onOpaqueChange: ((occluded: boolean) => void) | null = null;

  constructor() {
    Game.onViewportChange(() => this.relayoutVisiblePanels());
  }

  get hasOpaqueFullscreen(): boolean {
    return this._opaquePanels.size > 0;
  }

  onOpaqueFullscreenChange(fn: ((occluded: boolean) => void) | null): void {
    this._onOpaqueChange = fn;
  }

  /** 全屏不透明二级页完全就位后标记遮挡，自动暂停并隐藏底层 HomeScene，杜绝双倍过绘 */
  setFullscreenOpaque(panel: PIXI.DisplayObject, opaque: boolean): void {
    const prev = this._opaquePanels.size > 0;
    if (opaque) this._opaquePanels.add(panel);
    else this._opaquePanels.delete(panel);
    const next = this._opaquePanels.size > 0;
    if (prev !== next) {
      this._onOpaqueChange?.(next);
    }
  }

  private _ensureAttached(): void {
    if (!this._container || !Game.stage) return;
    if (this._container.parent !== Game.stage) {
      Game.stage.sortableChildren = true;
      Game.stage.addChild(this._container);
    }
  }

  get container(): PIXI.Container {
    if (!this._container) {
      this._container = new PIXI.Container();
      this._container.sortableChildren = true;
      this._container.zIndex = 10000;
    }
    this._ensureAttached();
    return this._container;
  }

  onBroughtToFront(fn: (() => void) | null): void {
    this._afterBringToFront = fn;
  }

  bringToFront(): void {
    if (this._container && Game.stage) {
      Game.stage.sortableChildren = true;
      if (this._container.parent && this._container.parent !== Game.stage) {
        this._container.parent.removeChild(this._container);
      }
      if (this._container.parent === Game.stage) {
        Game.stage.removeChild(this._container);
      }
      this._container.zIndex = 10000;
      Game.stage.addChild(this._container);
    }
    this._afterBringToFront?.();
    ToastManager.ensureTop();
  }

  resetTransform(): void {
    if (!this._container) return;
    this._container.position.set(0, 0);
    this._container.scale.set(1, 1);
    this._container.pivot.set(0, 0);
    this._container.alpha = 1;
    this._container.rotation = 0;
  }

  closeAllPanels(): void {
    const hadOpaque = this._opaquePanels.size > 0;
    this._opaquePanels.clear();
    if (!this._container) {
      if (hadOpaque) this._onOpaqueChange?.(false);
      return;
    }
    for (const child of this._container.children) {
      if (!child.visible) continue;
      TweenManager.cancelTarget(child);
      const panel = child as unknown as { close?: (silent?: boolean) => void; _isOpen?: boolean };
      if (typeof panel.close === 'function') {
        try {
          panel.close(true);
          continue;
        } catch (e) {
          console.warn('[OverlayManager] close 失败', e);
        }
      }
      child.visible = false;
      child.alpha = 1;
      if (typeof panel._isOpen !== 'undefined') {
        panel._isOpen = false;
      }
    }
    if (hadOpaque) this._onOpaqueChange?.(false);
  }

  relayoutVisiblePanels(): void {
    this._ensureAttached();
    if (!this._container) return;
    for (const child of this._container.children) {
      if (!child.visible || typeof (child as any).relayout !== 'function') continue;
      try { (child as any).relayout(); } catch (e) {
        console.warn('[OverlayManager] relayout 失败', e);
      }
    }
  }
}

export const OverlayManager = new OverlayManagerClass();
