// The writing model behind writer.mjs, run by node-llama-cpp (MIT) on this computer.
import os from 'node:os';

// Half the processor at most: FL is usually playing at the same time.
const start = async (gpu = 'auto') => {
  const { getLlama } = await import('node-llama-cpp');
  return getLlama({ gpu, maxThreads: Math.max(2, Math.floor(os.cpus().length / 2)), build: 'never', progressLogs: false, logLevel: 'error' });
};

// Does the engine load on this computer, and on what?
export async function engine() {
  const llama = await start();
  const device = llama.gpu || 'cpu';
  await llama.dispose();
  return device;
}

export async function openModel(file, { gpu } = {}) {
  const { LlamaChatSession } = await import('node-llama-cpp');
  const llama = await start(gpu);
  const model = await llama.loadModel({ modelPath: file });
  const context = await model.createContext({ contextSize: 3072 });
  let session = null;
  const grammars = new Map();
  const quote = (w) => `"${w.replace(/["\\]/g, '')}"`;
  // A line of plain text that may only stop on one of the given words.
  const ending = async (words) => {
    const key = words.join('|');
    if (!grammars.has(key)) {
      grammars.clear();
      grammars.set(key, await llama.createGrammar({ grammar: `root ::= [A-Z(] rest " " (${words.map(quote).join(' | ')}) [.!?,]? "\\n"\nrest ::= [a-zA-Z0-9 ,'$&()-]{8,46}`, stopGenerationTriggers: ['\n'] }));
    }
    return grammars.get(key);
  };
  return {
    device: llama.gpu || 'cpu',
    async start(systemPrompt) {
      session?.dispose({ disposeSequence: false });
      session = new LlamaChatSession({ contextSequence: this.sequence ||= context.getSequence(), systemPrompt });
    },
    async say(text, { finish = null, maxTokens = 64 } = {}) {
      return session.prompt(text, {
        temperature: 0.9, topP: 0.95, minP: 0.06, maxTokens, seed: Math.floor(Math.random() * 2 ** 31),
        budgets: { thoughtTokens: 0 }, ...(finish?.length ? { grammar: await ending(finish) } : {}),
      });
    },
    async mark() { return session.getChatHistory(); },
    async back(history, turn = null) {
      session.setChatHistory(turn ? [...history, { type: 'user', text: turn.ask }, { type: 'model', response: [turn.answer] }] : history);
    },
    async close() { await context.dispose(); await model.dispose(); await llama.dispose(); },
  };
}
