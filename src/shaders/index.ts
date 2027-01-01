import binary from './binary.frag.glsl?raw';
import binaryMap from './binaryMap.frag.glsl?raw';
import composite from './composite.frag.glsl?raw';
import diskMap from './diskMap.frag.glsl?raw';
import down from './down.frag.glsl?raw';
import fullscreen from './fullscreen.vert.glsl?raw';
import fxaa from './fxaa.frag.glsl?raw';
import kerr from './kerr.frag.glsl?raw';
import noise from './noise.glsl?raw';
import ship from './ship.frag.glsl?raw';
import sky from './sky.glsl?raw';
import skyBake from './skyBake.frag.glsl?raw';
import stream from './stream.frag.glsl?raw';
import streamVertex from './stream.vert.glsl?raw';
import trace from './trace.glsl?raw';
import up from './up.frag.glsl?raw';
import wormhole from './wormhole.frag.glsl?raw';

const HEADER = '#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2D;\nprecision highp samplerCube;\n';
/** Comments go: some drivers reject characters outside ASCII, even there. */
const strip = (source: string) => source.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
const join = (...chunks: string[]) => HEADER + strip(chunks.join('\n'));

export const vertexShader = join(fullscreen);
/** Programs that draw something else than one triangle over the whole target. */
export const ownVertexShaders: Partial<Record<ProgramName, string>> = { stream: join(noise, streamVertex) };

export const fragmentShaders = {
  kerr: join(noise, trace, sky, kerr),
  binary: join(noise, trace, sky, binary),
  ellis: join(noise, trace, sky, wormhole),
  stream: join(noise, stream),
  diskMap: join(noise, diskMap),
  binaryMap: join(noise, binaryMap),
  skyBake: join(noise, skyBake),
  ship: join(ship),
  down: join(down),
  up: join(up),
  composite: join(composite),
  fxaa: join(fxaa),
};

export type ProgramName = keyof typeof fragmentShaders;
