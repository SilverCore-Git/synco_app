// AudioWorklet du moteur d'enregistrement WebCodecs (voiceRecorder.ts) : relaie le micro au fil principal par blocs
// d'environ 2048 échantillons (au lieu des blocs de 128 du moteur audio), en mono.
class PcmCaptureProcessor extends AudioWorkletProcessor {
    constructor() {
        super();
        this.buffer = new Float32Array(2048);
        this.filled = 0;
        this.port.onmessage = (e) => {
            if (e.data === 'flush' && this.filled > 0) {
                this.port.postMessage(this.buffer.slice(0, this.filled));
                this.filled = 0;
            }
        };
    }

    process(inputs) {
        const channel = inputs[0] && inputs[0][0];
        if (!channel) return true;
        let read = 0;
        while (read < channel.length) {
            const n = Math.min(channel.length - read, this.buffer.length - this.filled);
            this.buffer.set(channel.subarray(read, read + n), this.filled);
            this.filled += n;
            read += n;
            if (this.filled === this.buffer.length) {
                this.port.postMessage(this.buffer);
                this.buffer = new Float32Array(2048);
                this.filled = 0;
            }
        }
        return true;
    }
}

registerProcessor('synco-pcm-capture', PcmCaptureProcessor);
