import { type ClassValue, clsx } from 'clsx';
export function cn(...inputs: ClassValue[]) {
  // Las clases propias (`button`, `input`) no compiten entre sí: no hace falta
  // tailwind-merge, que pesaba más que toda la pantalla del cliente.
  return clsx(inputs);
}
export const formatDate = (date: string | undefined) =>
  date
    ? new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium' }).format(
        new Date(date),
      )
    : '—';
export const statusLabel = (status: string) =>
  ({
    active: 'Activo',
    inactive: 'Inactivo',
    paused: 'Pausado',
    ended: 'Finalizado',
    suspended: 'Suspendido',
    disabled: 'Deshabilitado',
    closed: 'Cerrada',
    available: 'Disponible',
    redeemed: 'Entregado',
    cancelled: 'Cancelado',
    pending: 'Pendiente',
    accepted: 'Aceptada',
    revoked: 'Revocada',
    owner: 'Propietario',
    admin: 'Administrador',
    employee: 'Empleado',
  })[status] ?? status;
