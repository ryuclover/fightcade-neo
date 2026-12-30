import { describe, expect, it } from 'vitest';
import { applySocdCleaner } from './input-manager.js';
import { diffInputMaskTransitions } from './nostalgist-core.js';
import { TrainingModeController } from './training-mode.js';
import { InputBit } from '@fightcade-neo/shared';

describe('Engine Input SOCD Cleaner & Training Mode++', () => {
  it('applies Neutral, Up-Priority, and Last-Input SOCD rules correctly', () => {
    const lr = InputBit.LEFT | InputBit.RIGHT;
    const ud = InputBit.UP | InputBit.DOWN;

    expect(applySocdCleaner(lr, 'neutral', 'right', null)).toBe(0);
    expect(applySocdCleaner(ud, 'neutral', null, 'up')).toBe(0);
    expect(applySocdCleaner(ud, 'up-priority', null, 'down')).toBe(InputBit.UP);
    expect(applySocdCleaner(lr, 'last-input', 'left', null)).toBe(InputBit.LEFT);
    expect(applySocdCleaner(ud, 'last-input', null, 'down')).toBe(InputBit.DOWN);
  });

  it('records input history with frame durations and dummy slots', () => {
    const tr = new TrainingModeController();
    tr.recordP1InputHistory(InputBit.DOWN);
    tr.recordP1InputHistory(InputBit.DOWN);
    tr.recordP1InputHistory(InputBit.DOWN | InputBit.RIGHT);
    tr.recordP1InputHistory(InputBit.RIGHT | InputBit.LP);

    const hist = tr.getInputHistory();
    expect(hist[0].buttons).toEqual(['LP']);
    expect(hist[0].directionLabel).toBe('→');
    expect(hist[2].frames).toBe(2);

    tr.startRecordingSlot(0);
    tr.computeDummyInput(InputBit.RIGHT, { facing: -1, action: 'idle' } as never);
    tr.computeDummyInput(InputBit.LP, { facing: -1, action: 'idle' } as never);
    tr.stopRecording();
    expect(tr.getSlotLengths()[0]).toBe(2);
  });

  it('diffs 16-bit Player 2 input mask transitions cleanly for FBNeo remote injection', () => {
    const t1 = diffInputMaskTransitions(0, InputBit.RIGHT | InputBit.LP);
    expect(t1.pressed).toEqual(['right', 'y']);
    expect(t1.released).toEqual([]);

    const t2 = diffInputMaskTransitions(InputBit.RIGHT | InputBit.LP, InputBit.DOWN | InputBit.MK);
    expect(t2.pressed).toEqual(['down', 'a']);
    expect(t2.released).toEqual(['right', 'y']);
  });
});
