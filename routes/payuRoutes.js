// routes/payuRoutes.js — PayU payment ke baad yahan POST karta hai (PAYU_SUCCESS_URL / PAYU_FAILURE_URL)
// Login nahi hota (request PayU ke page se aati hai); hash + PayU verify API se check hota hai.
import express from "express";
import { payuSuccess, payuFailure, payuReturnGet } from "../controllers/paymentController.js";

const router = express.Router();

router.post("/success", payuSuccess);
router.post("/failure", payuFailure);
// Phone par UPI app se lautne par kabhi GET aata hai
router.get("/success", payuReturnGet);
router.get("/failure", payuReturnGet);

export default router;
