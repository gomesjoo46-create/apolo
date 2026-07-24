import { Router, type IRouter } from "express";
import healthRouter from "./health";
import playersRouter from "./players";
import managersRouter from "./managers";
import formationsRouter from "./formations";
import catalogRouter from "./catalog";
import teamsRouter from "./teams";
import adminRouter from "./admin";
import authRouter from "./auth";
import suggestionsRouter from "./suggestions";
import managerSuggestionsRouter from "./manager-suggestions";
import cardsRouter from "./cards";
import ttsRouter from "./tts";
import tacticsRouter from "./tactics";
import analyticsRouter from "./analytics";
import feedbackRouter from "./feedback";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(analyticsRouter);
router.use(feedbackRouter);
router.use(suggestionsRouter);
router.use(managerSuggestionsRouter);
router.use(cardsRouter);
router.use(playersRouter);
router.use(managersRouter);
router.use(formationsRouter);
router.use(catalogRouter);
router.use(teamsRouter);
router.use(adminRouter);
router.use(ttsRouter);
router.use(tacticsRouter);

export default router;
