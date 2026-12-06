import api from './axios';
import type { GroupDTO, GroupDetailDTO } from '@/types';

/** Outcome of checking (dryRun) or running a student import; each error names its sheet row. */
export interface StudentImportResult {
  dryRun: boolean;
  totalRows: number;
  toAdd: number;
  alreadyInGroup: number;
  /** Existing students whose name is taken from the sheet. */
  namesUpdated: number;
  errors: string[];
}

export const groupsApi = {
  list: () =>
    api.get<{ success: true; data: { groups: GroupDTO[] } }>('/groups'),

  get: (id: string) =>
    api.get<{ success: true; data: { group: GroupDetailDTO } }>(`/groups/${id}`),

  create: (data: { name: string; seminar: string; year: string; emailNotificationsDefault?: boolean }) =>
    api.post<{ success: true; data: { group: GroupDTO } }>('/groups', data),

  update: (id: string, data: Partial<{ name: string; seminar: string; year: string; emailNotificationsDefault: boolean }>) =>
    api.put<{ success: true; data: { group: GroupDTO } }>(`/groups/${id}`, data),

  delete: (id: string) =>
    api.delete(`/groups/${id}`),

  addStudent: (groupId: string, data: { name: string; email: string; githubUsername?: string }) =>
    api.post(`/groups/${groupId}/students`, data),

  removeStudent: (groupId: string, studentId: string) =>
    api.delete(`/groups/${groupId}/students/${studentId}`),

  removeStudents: (groupId: string, studentIds: string[]) =>
    api.post<{ success: true; data: { removed: number } }>(`/groups/${groupId}/students/remove-bulk`, { studentIds }),

  updateStudent: (groupId: string, studentId: string, data: Partial<{ name: string; email: string; githubUsername: string }>) =>
    api.put(`/groups/${groupId}/students/${studentId}`, data),

  /** With dryRun the server only checks the file and reports what would happen. */
  importStudents: (groupId: string, file: File, dryRun = false) => {
    const form = new FormData();
    form.append('file', file);
    return api.post<{ success: true; data: StudentImportResult }>(
      `/groups/${groupId}/import`, form, dryRun ? { params: { dryRun: 'true' } } : undefined,
    );
  },

  downloadImportTemplate: () =>
    api.get('/groups/import-template', { responseType: 'blob' }),

  /** The group's students in the import's columns - uploading it fills another group. */
  exportStudents: (groupId: string) =>
    api.get(`/groups/${groupId}/students/export`, { responseType: 'blob' }),

  resetPassword: (groupId: string, studentId: string) =>
    api.post(`/groups/${groupId}/reset-password/${studentId}`),
};
