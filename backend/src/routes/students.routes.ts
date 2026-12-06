import { Router } from 'express';
import { verifyAccessTokenMiddleware } from '../middleware/auth';
import { requireRole } from '../middleware/role';
import * as studentsController from '../controllers/students.controller';

const router = Router();
router.use(verifyAccessTokenMiddleware, requireRole('ADMIN'));

router.get('/', (req, res) => {
  if (req.query.email !== undefined) {
    return studentsController.findByEmail(req, res);
  }
  return studentsController.searchStudents(req, res);
});

router.get('/overview', studentsController.overview);
// The students active in the last few minutes.
router.get('/online', studentsController.online);
router.get('/:id/profile', studentsController.profile);
router.post('/', studentsController.createStudent);
router.put('/:id', studentsController.updateStudent);
router.post('/:id/reset-password', studentsController.resetPassword);
router.delete('/:id', studentsController.deleteStudent);

export default router;
