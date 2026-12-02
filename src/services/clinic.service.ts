import { NotFoundError } from "@/lib/errors";
import { clinicRepository } from "@/repositories/user.repository";

export const clinicService = {
  async getTimezone(clinicId: string): Promise<string> {
    const clinic = await clinicRepository.findById(clinicId);
    if (!clinic) throw new NotFoundError("Clinic");
    return clinic.timezone;
  },

  async get(clinicId: string) {
    const clinic = await clinicRepository.findById(clinicId);
    if (!clinic) throw new NotFoundError("Clinic");
    return clinic;
  },
};
