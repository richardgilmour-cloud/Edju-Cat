"""Try one short Studios H.264 clip. Keep the source unless verification passes."""
import hashlib
import math
import sys
from pathlib import Path

import av
import numpy as np


def colour(stream):
    c = stream.codec_context
    return c.color_range, c.color_trc, c.colorspace, c.color_primaries


def audio_packet(packet):
    return (packet.pts, packet.duration, hashlib.sha256(bytes(packet)).digest())


def luma(frame):
    plane = frame.planes[0]
    return np.frombuffer(plane, np.uint8).reshape(-1, plane.line_size)[:frame.height, :frame.width]


def transcode(source, target):
    with av.open(source) as src:
        if len(src.streams) != 2 or len(src.streams.video) != 1 or len(src.streams.audio) != 1:
            return False
        video, audio = src.streams.video[0], src.streams.audio[0]
        if (video.codec_context.name != 'h264' or video.pix_fmt != 'yuv420p'
                or not video.guessed_rate or not video.frames or video.frames > 3600
                or video.width * video.height > 1920 * 1080
                or not src.duration or src.duration > 150 * av.time_base):
            return False
        video.codec_context.thread_count = 2
        times, audio_hashes, samples, durations = [], [], {}, {}
        with av.open(target, 'w', format='mp4') as out:
            enc = out.add_stream('libx264', rate=video.guessed_rate)
            enc.width, enc.height, enc.pix_fmt = video.width, video.height, video.pix_fmt
            enc.time_base = video.time_base
            c = enc.codec_context
            c.time_base, c.thread_count = video.time_base, 4
            c.color_range, c.color_trc, c.colorspace, c.color_primaries = colour(video)
            if video.sample_aspect_ratio:
                c.sample_aspect_ratio = video.sample_aspect_ratio
            enc.options = {'crf': '22', 'preset': 'medium', 'x264-params': 'force-cfr=0'}
            audio_out = out.add_stream_from_template(audio)

            def mux(packet):
                packet.duration = durations.pop(packet.pts)
                out.mux(packet)

            for packet in src.demux():
                if packet.stream.type == 'audio':
                    if packet.size:
                        audio_hashes.append(audio_packet(packet))
                        packet.stream = audio_out
                        out.mux(packet)
                    continue
                for frame in packet.decode():
                    if (frame.pts is None or frame.rotation or frame.interlaced_frame
                            or len(times) >= video.frames or frame.format.name != 'yuv420p'):
                        return False
                    if len(times) % 8 == 0:
                        samples[frame.pts] = luma(frame).copy()
                    times.append(frame.pts)
                    durations[frame.pts] = frame.duration
                    frame.pict_type = 0
                    for encoded in enc.encode(frame):
                        mux(encoded)
            for encoded in enc.encode(None):
                mux(encoded)

        if durations or target.stat().st_size >= source.stat().st_size * 0.98:
            return False
        with av.open(target) as result:
            output = result.streams.video[0]
            output.codec_context.thread_count = 2
            if (output.width != video.width or output.height != video.height
                    or output.time_base != video.time_base or colour(output) != colour(video)
                    or output.sample_aspect_ratio != video.sample_aspect_ratio
                    or abs(src.duration - result.duration) >= 2000
                    or result.streams.audio[0].time_base != audio.time_base):
                return False
            decoded, packets, errors = [], [], []
            for packet in result.demux():
                if packet.stream.type == 'audio':
                    if packet.size:
                        packets.append(audio_packet(packet))
                    continue
                for frame in packet.decode():
                    decoded.append(frame.pts)
                    if frame.pts in samples:
                        diff = np.subtract(samples.pop(frame.pts), luma(frame), dtype=np.float32)
                        errors.append(float(np.mean(diff * diff)))

            def psnr(mse):
                return 10 * math.log10(65025 / max(1e-8, mse))

            return (len(times) == video.frames and times == decoded and packets == audio_hashes
                    and not samples and errors and psnr(np.mean(errors)) >= 40
                    and psnr(max(errors)) >= 35)


if __name__ == '__main__':
    print('verified' if transcode(Path(sys.argv[1]), Path(sys.argv[2])) else 'original')
