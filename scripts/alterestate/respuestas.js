// Lee las respuestas de la terminal desde el inicio, para que un SI que llegue mientras el formulario se llena no se pierda.
// Un SI leído antes de que se haga la pregunta se descartaba y contaba como "no".
const readline = require('node:readline');

let answers = null;

function startAnswers() {
  if (answers) return;
  const rl = readline.createInterface({ input: process.stdin });
  answers = { rl, lines: [], waiting: null, closed: false };
  rl.on('line', line => {
    if (answers.waiting) { const resolve = answers.waiting; answers.waiting = null; resolve(line); }
    else answers.lines.push(line);
  });
  // Stdin cerrado sin respuesta cuenta como "no": la pregunta no se queda colgada.
  rl.on('close', () => {
    answers.closed = true;
    if (answers.waiting) { const resolve = answers.waiting; answers.waiting = null; resolve(''); }
  });
}

function nextAnswer(prompt) {
  console.log(prompt);
  if (answers.lines.length) return Promise.resolve(answers.lines.shift());
  if (answers.closed) return Promise.resolve('');
  return new Promise(resolve => { answers.waiting = resolve; });
}

function stopAnswers() {
  if (answers) answers.rl.close();
}

module.exports = { startAnswers, nextAnswer, stopAnswers };
