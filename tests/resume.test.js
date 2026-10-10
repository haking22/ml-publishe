const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { pendingTasks, formIdOf } = require('../src/browser/publisher');

describe('Finding the stopped form tab', () => {
  test('the form id survives the step changing in the URL', () => {
    const one = 'https://vendedores.mercadolibre.com.do/publicar-inmueble/618344055-list_vis_omni_res-e46ba0660696/list-step-one';
    const two = 'https://vendedores.mercadolibre.com.do/publicar-inmueble/618344055-list_vis_omni_res-e46ba0660696/list-step-two?x=1';
    assert.equal(formIdOf(one), '618344055-list_vis_omni_res-e46ba0660696');
    assert.equal(formIdOf(two), formIdOf(one));
  });

  test('two different listings have different form ids', () => {
    const a = 'https://vendedores.mercadolibre.com.do/publicar-inmueble/618344055-list_vis_omni_res-e46ba0660696/list-step-one';
    const b = 'https://vendedores.mercadolibre.com.do/publicar-inmueble/618344055-list_vis_omni_res-988e8d1dda12/list-step-one';
    assert.notEqual(formIdOf(a), formIdOf(b));
  });

  test('a page that is not a listing form has no id', () => {
    assert.equal(formIdOf('https://www.mercadolibre.com.do/'), null);
  });
});

describe('Resuming a stopped publication', () => {
  test('a stopped location resumes by confirming the location task', () => {
    assert.deepEqual(pendingTasks('Ubicación', 'location_task'), ['location_task']);
  });

  test('a stage that stopped without a task starts from its first task', () => {
    assert.deepEqual(pendingTasks('Ubicación', undefined), ['location_task']);
    assert.deepEqual(pendingTasks('Título y descripción', undefined), ['title_task', 'description_task']);
  });

  test('a stage that stopped at its second task skips the first', () => {
    assert.deepEqual(pendingTasks('Título y descripción', 'description_task'), ['description_task']);
    assert.deepEqual(pendingTasks('Precio y contacto', 'sellerContact_task'), ['sellerContact_task']);
  });

  test('a stopped price keeps the contact task still pending', () => {
    assert.deepEqual(pendingTasks('Precio y contacto', 'composited_prices_task'), ['composited_prices_task', 'sellerContact_task']);
  });

  test('stages without tasks cannot be resumed', () => {
    assert.equal(pendingTasks('Abriendo formulario', undefined), null);
    assert.equal(pendingTasks('Categoría', undefined), null);
    assert.equal(pendingTasks('Publicando', undefined), null);
  });
});
