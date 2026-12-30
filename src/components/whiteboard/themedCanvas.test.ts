import { describe, expect, test } from 'bun:test';
import { themeCanvasContext } from './themedCanvas';

// Contexte 2D minimal : canevas de 200 × 100 pixels, échelle 2 (écran dense).
const fakeContext = (pixel: number[] = [0, 0, 0, 0], offset = 0) => {
    const calls: string[] = [];
    const ctx = {
        canvas: { width: 200, height: 100 },
        fillStyle: '#ffffff',
        getTransform: () => ({ a: 2, b: 0, c: 0, d: 2, e: offset, f: offset }),
        fillRect: () => { calls.push('fill'); },
        clearRect: () => { calls.push('clear'); },
        getImageData: () => ({ data: Uint8ClampedArray.from(pixel) }),
    } as unknown as CanvasRenderingContext2D;
    themeCanvasContext(ctx);
    return { ctx, calls };
};

describe('themeCanvasContext', () => {
    test('le fond blanc par défaut devient transparent', () => {
        const { ctx, calls } = fakeContext();
        ctx.fillRect(0, 0, 100, 50);
        expect(calls).toEqual(['clear']);
    });

    test('un fond choisi est peint', () => {
        const { ctx, calls } = fakeContext();
        ctx.fillStyle = '#fff5f5';
        ctx.fillRect(0, 0, 100, 50);
        expect(calls).toEqual(['fill']);
    });

    test('une forme blanche reste blanche', () => {
        const small = fakeContext();
        small.ctx.fillRect(0, 0, 40, 20);
        expect(small.calls).toEqual(['fill']);
        const moved = fakeContext([0, 0, 0, 0], 12);
        moved.ctx.fillRect(0, 0, 100, 50);
        expect(moved.calls).toEqual(['fill']);
    });

    test('la pipette lit du blanc sur le fond, la couleur ailleurs', () => {
        expect([...fakeContext().ctx.getImageData(0, 0, 1, 1).data]).toEqual([255, 255, 255, 255]);
        expect([...fakeContext([10, 20, 30, 255]).ctx.getImageData(0, 0, 1, 1).data]).toEqual([10, 20, 30, 255]);
    });
});
