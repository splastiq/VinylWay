/// <reference lib="webworker" />
// Essentia.js (AGPL-3.0) runs only inside this worker; it is created lazily for
// tracks without a cached analysis and terminated when idle.
import { EssentiaWASM } from 'essentia.js/dist/essentia-wasm.es.js';
import Essentia from 'essentia.js/dist/essentia.js-core.es.js';
import { AnalysisRequest, AnalysisResponse, analyzeWithEssentia } from './track-analysis.core';

let essentia: Essentia | null = null;

addEventListener('message', ({ data }: MessageEvent<AnalysisRequest>) => {
  let response: AnalysisResponse;
  try {
    essentia ??= new Essentia(EssentiaWASM);
    response = { id: data.id, result: analyzeWithEssentia(essentia, data) };
  } catch (error) {
    response = {
      id: data.id,
      error: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
    };
  }
  postMessage(response);
});
