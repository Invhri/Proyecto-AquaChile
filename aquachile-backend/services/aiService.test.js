const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const { test } = require('node:test');

const pdfBytes = Buffer.from('%PDF-1.7\nsynthetic CV');
const questions = [
  '¿Qué experiencia tienes relacionada con este cargo?',
  '¿Cómo abordaste un desafío técnico en tu trayectoria?',
  '¿Qué herramientas utilizas en tu trabajo diario?',
  '¿Cómo colaboras con equipos de distintas áreas?',
  '¿Qué competencias te gustaría seguir desarrollando?'
];
let responseText = JSON.stringify({
  etiquetas: ['Experiencia técnica', 'Trabajo en equipo'],
  preguntas: questions
});
const generateContentCalls = [];
const originalLoad = Module._load;
const originalReadFile = fs.promises.readFile;

Module._load = function (request, parent, isMain) {
  if (request === '@google/genai') {
    return {
      GoogleGenAI: class {
        constructor(options) {
          this.options = options;
          this.models = {
            generateContent: async (requestOptions) => {
              generateContentCalls.push({ clientOptions: options, requestOptions });
              return { text: responseText };
            }
          };
        }
      },
      Type: { OBJECT: 'OBJECT', ARRAY: 'ARRAY', STRING: 'STRING' }
    };
  }
  return originalLoad.call(this, request, parent, isMain);
};

const { analyzeCandidate } = require('./aiService');
Module._load = originalLoad;

test('analiza PDFs mediante inlineData y normaliza etiquetas y preguntas', async () => {
  const originalApiKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'test-key';
  fs.promises.readFile = async () => pdfBytes;

  try {
    const result = await analyzeCandidate({
      file: { path: 'cv.pdf', originalname: 'cv.pdf', mimetype: 'application/pdf' },
      cargo: 'Analista de Sistemas'
    });

    assert.deepEqual(result, {
      etiquetas: ['Experiencia técnica', 'Trabajo en equipo'],
      preguntas: questions
    });
    assert.equal(generateContentCalls.length, 1);
    assert.equal(generateContentCalls[0].requestOptions.model, 'gemini-3.5-flash-lite');
    assert.equal(
      generateContentCalls[0].requestOptions.contents[0].inlineData.data,
      pdfBytes.toString('base64')
    );
    assert.equal(generateContentCalls[0].requestOptions.config.maxOutputTokens, 512);
    assert.equal(generateContentCalls[0].requestOptions.config.thinkingConfig.thinkingLevel, 'minimal');
    assert.equal('temperature' in generateContentCalls[0].requestOptions.config, false);
    assert.equal(generateContentCalls[0].clientOptions.httpOptions.retryOptions.attempts, 1);
  } finally {
    fs.promises.readFile = originalReadFile;
    if (originalApiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalApiKey;
  }
});

test('no intenta analizar archivos Word', async () => {
  const originalApiKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'test-key';

  try {
    const result = await analyzeCandidate({
      file: { path: 'cv.docx', originalname: 'cv.docx', mimetype: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
      cargo: 'Analista de Sistemas'
    });

    assert.equal(result, null);
    assert.equal(generateContentCalls.length, 1);
  } finally {
    if (originalApiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalApiKey;
  }
});

test('rechaza una respuesta que no contiene cinco preguntas', async () => {
  const originalApiKey = process.env.GEMINI_API_KEY;
  const originalResponseText = responseText;
  process.env.GEMINI_API_KEY = 'test-key';
  responseText = JSON.stringify({ etiquetas: [], preguntas: ['Una pregunta'] });
  fs.promises.readFile = async () => pdfBytes;

  try {
    await assert.rejects(
      analyzeCandidate({
        file: { path: 'cv.pdf', originalname: 'cv.pdf', mimetype: 'application/pdf' },
        cargo: 'Analista de Sistemas'
      }),
      /exactamente 5 preguntas/
    );
  } finally {
    fs.promises.readFile = originalReadFile;
    responseText = originalResponseText;
    if (originalApiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalApiKey;
  }
});
