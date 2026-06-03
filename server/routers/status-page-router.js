let express = require("express");
const dayjs = require("dayjs");
const apicache = require("../modules/apicache");
const { UptimeKumaServer } = require("../uptime-kuma-server");
const StatusPage = require("../model/status_page");
const { allowDevAllOrigin, sendHttpError } = require("../util-server");
const { R } = require("redbean-node");
const { badgeConstants } = require("../../src/util");
const { makeBadge } = require("badge-maker");
const { UptimeCalculator } = require("../uptime-calculator");

let router = express.Router();

let cache = apicache.middleware;
const server = UptimeKumaServer.getInstance();

router.get("/status/:slug", cache("5 minutes"), async (request, response) => {
    let slug = request.params.slug;
    slug = slug.toLowerCase();
    await StatusPage.handleStatusPageResponse(response, server.indexHTML, slug);
});

router.get("/status/:slug/rss", cache("5 minutes"), async (request, response) => {
    let slug = request.params.slug;
    slug = slug.toLowerCase();
    await StatusPage.handleStatusPageRSSResponse(response, slug, request);
});

router.get("/status", cache("5 minutes"), async (request, response) => {
    let slug = "default";
    await StatusPage.handleStatusPageResponse(response, server.indexHTML, slug);
});

router.get("/status-page", cache("5 minutes"), async (request, response) => {
    let slug = "default";
    await StatusPage.handleStatusPageResponse(response, server.indexHTML, slug);
});

// Status page config, incident, monitor list
router.get("/api/status-page/:slug", cache("5 minutes"), async (request, response) => {
    allowDevAllOrigin(response);
    let slug = request.params.slug;
    slug = slug.toLowerCase();

    try {
        // Get Status Page
        let statusPage = await R.findOne("status_page", " slug = ? ", [slug]);

        if (!statusPage) {
            sendHttpError(response, "Status Page Not Found");
            return null;
        }

        let statusPageData = await StatusPage.getStatusPageData(statusPage);

        // Response
        response.json(statusPageData);
    } catch (error) {
        sendHttpError(response, error.message);
    }
});

// Status Page Polling Data
// Can fetch only if published
router.get("/api/status-page/heartbeat/:slug", cache("1 minutes"), async (request, response) => {
    allowDevAllOrigin(response);

    try {
        let heartbeatList = {};
        let uptimeList = {};

        let slug = request.params.slug;
        slug = slug.toLowerCase();
        let statusPageID = await StatusPage.slugToID(slug);

        let monitorIDList = await R.getCol(
            `
            SELECT monitor_group.monitor_id FROM monitor_group, \`group\`
            WHERE monitor_group.group_id = \`group\`.id
            AND public = 1
            AND \`group\`.status_page_id = ?
        `,
            [statusPageID]
        );

        for (let monitorID of monitorIDList) {
            let list = await R.getAll(
                `
                    SELECT * FROM heartbeat
                    WHERE monitor_id = ?
                    ORDER BY time DESC
                    LIMIT 100
            `,
                [monitorID]
            );

            list = R.convertToBeans("heartbeat", list);
            heartbeatList[monitorID] = list.reverse().map((row) => row.toPublicJSON());

            const uptimeCalculator = await UptimeCalculator.getUptimeCalculator(monitorID);
            uptimeList[`${monitorID}_24`] = uptimeCalculator.get24Hour().uptime;
        }

        response.json({
            heartbeatList,
            uptimeList,
        });
    } catch (error) {
        sendHttpError(response, error.message);
    }
});

// Status Page Daily Uptime Data
// Returns one aggregated bucket per day (UTC) for each public monitor, instead of per-heartbeat.
// Each day is classified as: ok (no downtime), partial (<= 5% downtime), down (> 5% downtime) or empty (no data).
// Downtime minutes are derived from the down heartbeat count * the monitor check interval
// (stat_daily does not store actual outage duration, so this is the best available approximation).
router.get("/api/status-page/daily-uptime/:slug", cache("5 minutes"), async (request, response) => {
    allowDevAllOrigin(response);

    try {
        // Number of days to display. Clamp to a sane range. Default 90.
        let days = parseInt(request.query.days, 10);
        if (isNaN(days)) {
            days = 90;
        }
        days = Math.max(1, Math.min(365, days));

        // Ratio of downtime above which a day is considered fully "down" (red) rather than "partial" (yellow).
        const partialThreshold = 0.05;

        let slug = request.params.slug;
        slug = slug.toLowerCase();
        let statusPageID = await StatusPage.slugToID(slug);

        let monitorIDList = await R.getCol(
            `
            SELECT monitor_group.monitor_id FROM monitor_group, \`group\`
            WHERE monitor_group.group_id = \`group\`.id
            AND public = 1
            AND \`group\`.status_page_id = ?
        `,
            [statusPageID]
        );

        // Current UTC day start (unix seconds), matching UptimeCalculator's daily key.
        const todayKey = dayjs.utc().startOf("day").unix();
        const dayList = [];
        for (let i = days - 1; i >= 0; i--) {
            dayList.push(todayKey - i * 86400);
        }

        let dailyUptimeList = {};

        // Oldest day in the window, as a UTC datetime string for the heartbeat query.
        const windowStart = dayjs.unix(dayList[0]).utc().format("YYYY-MM-DD HH:mm:ss");

        for (let monitorID of monitorIDList) {
            // Monitor check interval (seconds), used as a fallback to convert down counts to minutes.
            const interval = await R.getCell("SELECT `interval` FROM monitor WHERE id = ?", [ monitorID ]) || 60;

            // stat_daily gives us the cheap per-day TOTAL check count (and tells us which days
            // the monitor was actually active). Note: stat_daily.down folds PENDING into DOWN, so
            // we only use it for the denominator, not for the downtime figure.
            const uptimeCalculator = await UptimeCalculator.getUptimeCalculator(monitorID);
            const rawDays = uptimeCalculator.getDataArray(days, "day");

            const byTimestamp = {};
            for (let row of rawDays) {
                byTimestamp[row.timestamp] = row;
            }

            // Real downtime comes from the raw heartbeat table, which keeps the true status
            // (DOWN = 0, distinct from PENDING = 2). PENDING ("waiting for response" / retries)
            // is deliberately NOT counted as downtime. We fetch only DOWN beats, which is a tiny
            // set for a healthy monitor. duration is the seconds the monitor spent in that beat,
            // so summing it gives the actual outage duration.
            const downBeats = await R.getAll(
                `
                    SELECT time, duration FROM heartbeat
                    WHERE monitor_id = ? AND status = 0 AND time >= ?
            `,
                [ monitorID, windowStart ]
            );

            // Bucket real DOWN beats into UTC days, matching stat_daily's daily keys.
            const downByDay = {};
            for (let beat of downBeats) {
                const dayKey = dayjs.utc(beat.time).startOf("day").unix();
                if (!downByDay[dayKey]) {
                    downByDay[dayKey] = { count: 0, seconds: 0 };
                }
                downByDay[dayKey].count += 1;
                downByDay[dayKey].seconds += beat.duration || 0;
            }

            let monitorDays = [];
            let uptimeSum = 0;
            let uptimeCount = 0;

            for (let timestamp of dayList) {
                const row = byTimestamp[timestamp];
                const total = row ? row.up + row.down : 0;
                const down = downByDay[timestamp]?.count || 0;
                const downSeconds = downByDay[timestamp]?.seconds || 0;

                let level;
                let uptime = null;
                let downMinutes = 0;

                if (total === 0) {
                    level = "empty";
                } else {
                    // PENDING beats count as neither up nor down, so uptime = (total - realDown) / total.
                    uptime = (total - down) / total;
                    // Prefer the actual outage duration; fall back to count * interval if unavailable.
                    downMinutes = downSeconds > 0 ? Math.round(downSeconds / 60) : Math.round((down * interval) / 60);
                    const downRatio = down / total;

                    if (down === 0) {
                        level = "ok";
                    } else if (downRatio > partialThreshold) {
                        level = "down";
                    } else {
                        level = "partial";
                    }

                    uptimeSum += uptime;
                    uptimeCount += 1;
                }

                monitorDays.push({
                    timestamp,
                    up: total - down,
                    down,
                    uptime,
                    downMinutes,
                    level,
                });
            }

            dailyUptimeList[monitorID] = {
                // Window uptime = mean of each day's uptime % (days with no data are ignored).
                uptime: uptimeCount > 0 ? uptimeSum / uptimeCount : null,
                days: monitorDays,
            };
        }

        response.json({
            days,
            dailyUptimeList,
        });
    } catch (error) {
        sendHttpError(response, error.message);
    }
});

// Status page's manifest.json
router.get("/api/status-page/:slug/manifest.json", cache("1440 minutes"), async (request, response) => {
    allowDevAllOrigin(response);
    let slug = request.params.slug;
    slug = slug.toLowerCase();

    try {
        // Get Status Page
        let statusPage = await R.findOne("status_page", " slug = ? ", [slug]);

        if (!statusPage) {
            sendHttpError(response, "Not Found");
            return;
        }

        // Response
        response.json({
            name: statusPage.title,
            start_url: "/status/" + statusPage.slug,
            display: "standalone",
            icons: [
                {
                    src: statusPage.icon,
                    sizes: "128x128",
                    type: "image/png",
                },
            ],
        });
    } catch (error) {
        sendHttpError(response, error.message);
    }
});

router.get("/api/status-page/:slug/incident-history", cache("5 minutes"), async (request, response) => {
    allowDevAllOrigin(response);

    try {
        let slug = request.params.slug;
        slug = slug.toLowerCase();
        let statusPageID = await StatusPage.slugToID(slug);

        if (!statusPageID) {
            sendHttpError(response, "Status Page Not Found");
            return;
        }

        const cursor = request.query.cursor || null;
        const result = await StatusPage.getIncidentHistory(statusPageID, cursor, true);
        response.json({
            ok: true,
            ...result,
        });
    } catch (error) {
        sendHttpError(response, error.message);
    }
});

// overall status-page status badge
router.get("/api/status-page/:slug/badge", cache("5 minutes"), async (request, response) => {
    allowDevAllOrigin(response);
    let slug = request.params.slug;
    slug = slug.toLowerCase();
    const statusPageID = await StatusPage.slugToID(slug);
    const {
        label,
        upColor = badgeConstants.defaultUpColor,
        downColor = badgeConstants.defaultDownColor,
        partialColor = "#F6BE00",
        maintenanceColor = "#808080",
        style = badgeConstants.defaultStyle,
    } = request.query;

    try {
        let monitorIDList = await R.getCol(
            `
            SELECT monitor_group.monitor_id FROM monitor_group, \`group\`
            WHERE monitor_group.group_id = \`group\`.id
            AND public = 1
            AND \`group\`.status_page_id = ?
        `,
            [statusPageID]
        );

        let hasUp = false;
        let hasDown = false;
        let hasMaintenance = false;

        for (let monitorID of monitorIDList) {
            // retrieve the latest heartbeat
            let beat = await R.getAll(
                `
                    SELECT * FROM heartbeat
                    WHERE monitor_id = ?
                    ORDER BY time DESC
                    LIMIT 1
            `,
                [monitorID]
            );

            // to be sure, when corresponding monitor not found
            if (beat.length === 0) {
                continue;
            }
            // handle status of beat
            if (beat[0].status === 3) {
                hasMaintenance = true;
            } else if (beat[0].status === 2) {
                // ignored
            } else if (beat[0].status === 1) {
                hasUp = true;
            } else {
                hasDown = true;
            }
        }

        const badgeValues = { style };

        if (!hasUp && !hasDown && !hasMaintenance) {
            // return a "N/A" badge in naColor (grey), if monitor is not public / not available / non exsitant

            badgeValues.message = "N/A";
            badgeValues.color = badgeConstants.naColor;
        } else {
            if (hasMaintenance) {
                badgeValues.label = label ? label : "";
                badgeValues.color = maintenanceColor;
                badgeValues.message = "Maintenance";
            } else if (hasUp && !hasDown) {
                badgeValues.label = label ? label : "";
                badgeValues.color = upColor;
                badgeValues.message = "Up";
            } else if (hasUp && hasDown) {
                badgeValues.label = label ? label : "";
                badgeValues.color = partialColor;
                badgeValues.message = "Degraded";
            } else {
                badgeValues.label = label ? label : "";
                badgeValues.color = downColor;
                badgeValues.message = "Down";
            }
        }

        // build the svg based on given values
        const svg = makeBadge(badgeValues);

        response.type("image/svg+xml");
        response.send(svg);
    } catch (error) {
        sendHttpError(response, error.message);
    }
});

module.exports = router;
