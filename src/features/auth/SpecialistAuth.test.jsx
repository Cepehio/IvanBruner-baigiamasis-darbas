import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import SpecialistAuth from './SpecialistAuth';
import { authService } from '@/services/api';
vi.mock('@/services/api', () => ({
  authService: { loginSpecialist: vi.fn(), requestPasswordReset: vi.fn() },
}));

beforeEach(() => vi.resetAllMocks());
afterEach(cleanup);

const fill = (label, value) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const submit = () => fireEvent.click(document.querySelector('form button[type="submit"]'));

it('specialistas prisijungia el. paštu ir slaptažodžiu; licencijos lauko formoje nėra', async () => {
  const user = { id: 3, role: 'specialist', name: 'Rūta Testė' };
  authService.loginSpecialist.mockResolvedValue({ token: 'jwt', user });
  const onLogin = vi.fn();
  render(<SpecialistAuth onLogin={onLogin} onClose={() => {}} />);
  expect(screen.queryByLabelText(/Licencij/)).toBeNull();
  fill(/El\. paštas/, 'ruta@test.rehabook.lt');
  fill(/Slaptažodis/, 'spec12345');
  submit();
  await waitFor(() => expect(onLogin).toHaveBeenCalledWith(user));
  expect(authService.loginSpecialist).toHaveBeenCalledWith('ruta@test.rehabook.lt', 'spec12345');
});

it('neteisingų prisijungimo duomenų klaida rodoma formoje, sesija nesukuriama', async () => {
  authService.loginSpecialist.mockRejectedValue(
    new Error('Neteisingas el. paštas arba slaptažodis.')
  );
  const onLogin = vi.fn();
  render(<SpecialistAuth onLogin={onLogin} onClose={() => {}} />);
  fill(/El\. paštas/, 'ruta@test.rehabook.lt');
  fill(/Slaptažodis/, 'neteisingas');
  submit();
  expect(await screen.findByText('Neteisingas el. paštas arba slaptažodis.')).toBeTruthy();
  expect(onLogin).not.toHaveBeenCalled();
});
