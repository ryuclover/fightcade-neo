import React, { useEffect, useRef } from 'react';
import { InputBit } from '@fightcade-neo/shared';
import { NeoFighterCore } from '@fightcade-neo/engine';

/**
 * Live recessed CRT preview canvas running an AI vs AI sparring match
 * inside the "LIVE FEATURED MATCH" card on the right column.
 */
export const MiniCrtPreview: React.FC<{ muted?: boolean }> = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const core = new NeoFighterCore();
    core.attachCanvas(canvas);
    core.reset();

    let rafId = 0;
    let tick = 0;

    const step = () => {
      tick++;
      // Step at ~30fps to keep lobby CPU ultra-low while looking crisp and alive
      if (tick % 2 === 0) {
        const snap = core.getSnapshot();
        const dist = snap.p2.x - snap.p1.x;
        let p1 = 0;
        let p2 = 0;

        if (Math.abs(dist) > 56) {
          p1 |= dist > 0 ? InputBit.RIGHT : InputBit.LEFT;
          p2 |= dist > 0 ? InputBit.LEFT : InputBit.RIGHT;
        } else {
          if (snap.frame % 31 === 0) p1 |= InputBit.MP;
          if (snap.frame % 47 === 0) p2 |= InputBit.DOWN | InputBit.MK;
          if (snap.frame % 73 === 0) p1 |= InputBit.LP | InputBit.MP | InputBit.HP;
          if (snap.frame % 23 < 6) p2 |= dist > 0 ? InputBit.RIGHT : InputBit.LEFT;
        }

        if (snap.p1.hp <= 0 || snap.p2.hp <= 0) {
          core.reset();
        } else {
          core.step(p1, p2, true);
        }
      }
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return (
    <div className="mini-crt-frame">
      <canvas ref={canvasRef} className="mini-crt-canvas" />
      <div className="crt-scanlines" style={{ opacity: 0.34 }} />
    </div>
  );
};
