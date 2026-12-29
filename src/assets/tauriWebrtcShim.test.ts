import { expect, test } from 'bun:test';
import { acceptBundleOnlySections } from './tauriWebrtcShim';

const sdp = (...lines: string[]) => lines.join('\r\n') + '\r\n';

test('offre de Firefox : la vidéo ajoutée en a=bundle-only passe du port 0 au port 9', () => {
    const offer = sdp('v=0', 'a=group:BUNDLE 0 1', 'm=audio 51234 UDP/TLS/RTP/SAVPF 109', 'a=mid:0', 'm=video 0 UDP/TLS/RTP/SAVPF 120 121', 'a=bundle-only', 'a=sendrecv', 'a=mid:1');
    expect(acceptBundleOnlySections(offer)).toBe(offer.replace('m=video 0 ', 'm=video 9 '));
});

test('média refusé (port 0 sans a=bundle-only) : inchangé, même à côté d\'une section bundle-only', () => {
    const offer = sdp('v=0', 'm=audio 0 UDP/TLS/RTP/SAVPF 109', 'a=inactive', 'm=application 0 UDP/DTLS/SCTP webrtc-datachannel', 'a=bundle-only');
    expect(acceptBundleOnlySections(offer)).toBe(offer.replace('m=application 0 ', 'm=application 9 '));
});

test('port déjà renseigné, ou description sans média : rien ne change', () => {
    const offer = sdp('v=0', 'm=video 40000 UDP/TLS/RTP/SAVPF 120', 'a=bundle-only');
    expect(acceptBundleOnlySections(offer)).toBe(offer);
    expect(acceptBundleOnlySections('')).toBe('');
});
