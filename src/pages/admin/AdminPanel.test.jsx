import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react';
import AdminPanel from './AdminPanel';
import { ToastProvider } from '@/components/ui';
import { statsService } from '@/services/api';
vi.mock('@/services/api', () => ({ statsService: { getAdmin: vi.fn() } }));

const specialist = {
  id: 7,
  name: 'Rūta Testė',
  title: 'Kineziterapeutė',
  license: 'LT-TEST-0001',
  experience: 5,
  email: 'ruta@test.rehabook.lt',
  phone: '',
  specialties: ['Masažas'],
  available: true,
  photo: 'RT',
};
const patient = {
  id: 3,
  name: 'Jonas',
  surname: 'Testas',
  email: 'jonas@test.rehabook.lt',
  phone: '',
  birthDate: '',
};

/** Atvaizduoja administratoriaus zona su netikromis issaugojimo funkcijomis ir jas grazina. */
function mount() {
  const props = {
    specialists: [specialist],
    patients: [patient],
    services: [],
    visits: [],
    onSaveSpecialist: vi.fn().mockResolvedValue(),
    onDeleteSpecialist: vi.fn().mockResolvedValue(),
    onSavePatient: vi.fn().mockResolvedValue(),
    onDeletePatient: vi.fn().mockResolvedValue(),
    onSaveService: vi.fn().mockResolvedValue(),
    onDeleteService: vi.fn().mockResolvedValue(),
    onToggleService: vi.fn().mockResolvedValue(),
    onLogout: vi.fn(),
  };
  render(
    <ToastProvider>
      <AdminPanel {...props} />
    </ToastProvider>
  );
  return props;
}
const openTab = (label) =>
  fireEvent.click(within(screen.getByRole('navigation')).getByRole('button', { name: label }));
/** Modalinio lango forma pagal lango antraste. */
const modalForm = (title) => screen.getByText(title).closest('.rb-modal').querySelector('form');
const type = (form, label, value) =>
  fireEvent.change(within(form).getByLabelText(label), { target: { value } });

beforeEach(() => {
  vi.resetAllMocks();
  statsService.getAdmin.mockResolvedValue(null);
});
afterEach(cleanup);

it('administratorius užregistruoja specialistą: licencijos numeris neprivalomas, bet jį galima įrašyti iš karto', async () => {
  const props = mount();
  openTab('Specialistai');
  const openForm = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Pridėti' }));
    return modalForm('Naujas specialistas');
  };
  const submit = (form) => fireEvent.click(within(form).getByRole('button', { name: 'Pridėti' }));

  // Be licencijos: laukas formoje yra, bet neprivalomas - tuscias numeris nesiunciamas.
  let form = openForm();
  const license = within(form).getByLabelText(/Licencijos nr\./);
  expect(license.required).toBe(false);
  expect(license.value).toBe('');
  type(form, /Vardas, Pavardė/, 'Jonas Naujas');
  type(form, /El\. paštas/, 'jonas.naujas@test.rehabook.lt');
  submit(form);
  await waitFor(() => expect(props.onSaveSpecialist).toHaveBeenCalledTimes(1));
  let [payload, id] = props.onSaveSpecialist.mock.calls[0];
  expect(id).toBeNull();
  expect(payload).toMatchObject({
    name: 'Jonas Naujas',
    email: 'jonas.naujas@test.rehabook.lt',
    available: true,
    password: 'spec1234',
  });
  expect(payload).not.toHaveProperty('license');

  // Su licencija: is naujo atidaryta forma tuscia, irasytas numeris issiunciamas be tarpu krastuose.
  await waitFor(() => expect(screen.queryByText('Naujas specialistas')).toBeNull());
  form = openForm();
  expect(within(form).getByLabelText(/Licencijos nr\./).value).toBe('');
  type(form, /Vardas, Pavardė/, 'Ona Licencijuota');
  type(form, /El\. paštas/, 'ona.licencijuota@test.rehabook.lt');
  type(form, /Licencijos nr\./, ' LT-TEST-0003 ');
  submit(form);
  await waitFor(() => expect(props.onSaveSpecialist).toHaveBeenCalledTimes(2));
  [payload, id] = props.onSaveSpecialist.mock.calls[1];
  expect(id).toBeNull();
  expect(payload).toMatchObject({
    name: 'Ona Licencijuota',
    email: 'ona.licencijuota@test.rehabook.lt',
    license: 'LT-TEST-0003',
    password: 'spec1234',
  });
});

it('redaguojant specialistą licencijos numerį galima įrašyti, pakeisti arba ištrinti', async () => {
  const props = mount();
  openTab('Specialistai');
  const openForm = () => {
    const row = screen.getByText('Rūta Testė').closest('.rb-list-row');
    fireEvent.click(within(row).getAllByRole('button')[0]);
    return modalForm('Redaguoti');
  };
  const save = (form) => fireEvent.click(within(form).getByRole('button', { name: 'Išsaugoti' }));

  let form = openForm();
  const license = within(form).getByLabelText(/Licencijos nr\./);
  expect(license.value).toBe('LT-TEST-0001');
  expect(license.required).toBe(false);
  fireEvent.change(license, { target: { value: ' LT-TEST-0002 ' } });
  save(form);
  await waitFor(() => expect(props.onSaveSpecialist).toHaveBeenCalledTimes(1));
  let [payload, id] = props.onSaveSpecialist.mock.calls[0];
  expect(id).toBe(7);
  expect(payload.license).toBe('LT-TEST-0002');
  expect(payload).not.toHaveProperty('password');

  // Istrintas numeris siunciamas kaip tuscia reiksme - serveris ja issaugo kaip null.
  await waitFor(() => expect(screen.queryByText('Redaguoti')).toBeNull());
  form = openForm();
  type(form, /Licencijos nr\./, '');
  save(form);
  await waitFor(() => expect(props.onSaveSpecialist).toHaveBeenCalledTimes(2));
  [payload, id] = props.onSaveSpecialist.mock.calls[1];
  expect(id).toBe(7);
  expect(payload.license).toBe('');
});

it('administratorius užregistruoja pacientą; pradinį slaptažodį priskiria forma', async () => {
  const props = mount();
  openTab('Pacientai');
  fireEvent.click(screen.getByRole('button', { name: 'Pridėti' }));
  const form = modalForm('Naujas pacientas');
  type(form, /^Vardas/, 'Ona');
  type(form, /^Pavardė/, 'Naujokė');
  type(form, /El\. paštas/, 'ona.naujoke@test.rehabook.lt');
  fireEvent.click(within(form).getByRole('button', { name: 'Pridėti' }));
  await waitFor(() => expect(props.onSavePatient).toHaveBeenCalledTimes(1));
  expect(props.onSavePatient).toHaveBeenCalledWith(
    {
      name: 'Ona',
      surname: 'Naujokė',
      email: 'ona.naujoke@test.rehabook.lt',
      phone: '',
      birthDate: '',
      password: 'pac12345',
    },
    null
  );
});
