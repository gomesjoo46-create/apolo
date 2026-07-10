import { Router, type IRouter } from "express";
import healthRouter from "./health";
import playersRouter from "./players";
import managersRouter from "./managers";
import formationsRouter from "./formations";
import catalogRouter from "./catalog";
import teamsRouter from "./teams";
import adminRouter from "./admin";

const router: IRouter = Router();

router.use(healthRouter);
router.use(playersRouter);
router.use(managersRouter);
router.use(formationsRouter);
router.use(catalogRouter);
router.use(teamsRouter);
router.use(adminRouter);

export default router;
