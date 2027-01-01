import APIClient from 'utils/ts/apiClient';

import {
  GradesByCourseType,
  GraduationAgreement,
  GetGraduationAgreement,
  GeneralEducation,
  CourseType,
  GraduationExcelUpload,
} from './APIDetail';

export const getGraduationAgreement = () => APIClient.request(new GetGraduationAgreement());

export const agreeGraduationCredits = APIClient.of(GraduationAgreement);

export const uploadGraduationExcel = APIClient.of(GraduationExcelUpload);

export const calculateGraduationCredits = APIClient.of(GradesByCourseType);

export const getGeneralEducation = APIClient.of(GeneralEducation);

export const getCourseType = APIClient.of(CourseType);
