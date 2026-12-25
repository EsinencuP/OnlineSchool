import { directorRoutes } from './director';
import { managerRoutes } from './manager';
import type { Routes } from './server';
import { studentRoutes } from './student';
import { teacherRoutes } from './teacher';

export const routes: Routes = {
  ...studentRoutes,
  ...teacherRoutes,
  ...managerRoutes,
  ...directorRoutes,
};
