import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';

const api = 'http://127.0.0.1:8000';
const password = 'Teste@2026!';
const email = () => `qa.uc12.${randomUUID()}@example.com`;

async function createAccount(request, address = email()) {
  const created = await request.post(`${api}/auth/register`, {
    data: { name: 'Personagem UC12', email: address, password },
  });
  expect(created.status(), 'CT-01: cadastro deve criar a conta.').toBe(201);
  return address;
}

async function signIn(request, address) {
  const response = await request.post(`${api}/auth/login`, {
    data: { email: address, password },
  });
  expect(response.status()).toBe(200);
  return (await response.json()).access_token;
}

async function openTasksWithToken(page, token) {
  await page.addInitScript(value => sessionStorage.setItem('tasklab_access_token', value), token);
  await page.goto('/inicio.html');
  await expect(page.locator('#task-list')).toBeVisible();
}

test('UC12 CT-01: cadastra conta e mostra confirmação no login', async ({ page }) => {
  const address = email();
  await page.goto('/cadastro.html');
  await page.getByLabel('Nome', { exact: true }).fill('Personagem UC12');
  await page.getByLabel('E-mail', { exact: true }).fill(address);
  await page.getByLabel('Senha', { exact: true }).fill(password);
  await page.getByLabel('Confirmação da senha', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Criar personagem' }).click();
  await expect(page).toHaveURL(/index\.html$/);
  await expect(page.getByRole('status')).toContainText('Conta criada com sucesso');
});

test('UC12 CT-02: bloqueia e-mail inválido sem enviar o cadastro', async ({ page }) => {
  let sent = false;
  page.on('request', request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/auth/register') sent = true;
  });
  await page.goto('/cadastro.html');
  await page.getByLabel('Nome', { exact: true }).fill('Personagem UC12');
  const address = page.getByLabel('E-mail', { exact: true });
  await address.fill('email-invalido');
  await page.getByLabel('Senha', { exact: true }).fill(password);
  await page.getByLabel('Confirmação da senha', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Criar personagem' }).click();
  expect(await address.evaluate(input => input.validity.typeMismatch)).toBe(true);
  expect(sent).toBe(false);
});

test('UC12 CT-03 e CT-04: login válido abre tarefas e senha incorreta é recusada', async ({ page, request }) => {
  const address = await createAccount(request);
  await page.goto('/index.html');
  await page.getByLabel('E-mail', { exact: true }).fill(address);
  await page.getByLabel('Senha', { exact: true }).fill('senha-incorreta');
  await page.getByRole('button', { name: 'Entrar na aventura' }).click();
  await expect(page.getByRole('status')).toContainText('E-mail ou senha inválidos.');
  await expect(page).toHaveURL(/index\.html$/);
  await page.getByLabel('Senha', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Entrar na aventura' }).click();
  await expect(page).toHaveURL(/inicio\.html$/);
  await expect(page.locator('#empty')).toBeVisible();
});

test('UC12 CT-06, CT-07, CT-08 e CT-09: valida título, edita, conclui e exclui tarefa', async ({ page, request }) => {
  const address = await createAccount(request);
  const token = await signIn(request, address);
  const headers = { Authorization: `Bearer ${token}` };
  const created = await request.post(`${api}/tasks`, {
    headers,
    data: { title: 'Missão UC12 - tarefa original', description: 'Validar criação da tarefa' },
  });
  expect(created.status()).toBe(201);
  const id = (await created.json()).id;
  await openTasksWithToken(page, token);

  await page.getByRole('link', { name: 'Nova missão' }).first().click();
  await page.locator('#description').fill('Descrição sem título');
  await page.locator('#save-task').click();
  expect(await page.locator('#title').evaluate(input => input.validity.valueMissing)).toBe(true);
  await expect(page).toHaveURL(/tarefa\.html$/);

  await page.goto(`/tarefa.html?id=${id}`);
  await expect(page.locator('#title')).toHaveValue('Missão UC12 - tarefa original');
  await page.locator('#title').fill('Missão UC12 - tarefa editada');
  await page.locator('#description').fill('Descrição atualizada');
  await page.locator('#save-task').click();
  await expect(page).toHaveURL(/inicio\.html$/);
  await expect(page.locator('#task-list')).toContainText('Missão UC12 - tarefa editada');
  await expect(page.locator('#task-list')).toContainText('Descrição atualizada');

  await page.locator('#task-list').getByRole('button', { name: 'Concluir missão' }).click();
  await expect(page.locator('#task-list')).toContainText('Concluída');

  await page.locator('#task-list').getByRole('button', { name: 'Remover do grimório' }).click();
  await expect(page.locator('#delete-dialog')).toBeVisible();
  await page.locator('#delete-dialog button[value=delete]').click();
  await expect(page.locator(`#task-list article:has-text("Missão UC12 - tarefa editada")`)).toHaveCount(0);
  const gone = await request.get(`${api}/tasks/${id}`, { headers });
  expect(gone.status()).toBe(404);
});
