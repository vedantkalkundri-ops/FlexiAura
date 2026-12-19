import { Router } from "express";
import { getStatus, transcribe } from "./voiceController.js";

const router = Router();

router.get("/status", getStatus);
router.post("/transcribe", transcribe);

export default router;
