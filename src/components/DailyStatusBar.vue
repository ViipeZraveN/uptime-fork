<template>
    <div class="daily-status-bar">
        <div class="bars" :aria-label="ariaLabel" role="img">
            <div
                v-for="(day, index) in days"
                :key="index"
                class="day"
                :class="['level-' + day.level, { hovered: hoveredIndex === index }]"
                @mouseenter="showTooltip(day, index, $event)"
                @mouseleave="hideTooltip"
            ></div>
        </div>
        <div
            v-if="days.length > 1 && $root.styleElapsedTime !== 'none'"
            class="d-flex justify-content-between align-items-center word"
        >
            <div>{{ $t("days", days.length) }}</div>
            <div v-if="$root.styleElapsedTime === 'with-line'" class="connecting-line"></div>
            <div>{{ $t("now") }}</div>
        </div>

        <Tooltip :content="tooltipContent" :x="tooltipX" :y="tooltipY" :position="tooltipPosition">
            <template #default="{ content }">
                <div class="tooltip-status" :class="content.statusClass">{{ content.statusText }}</div>
                <div class="tooltip-date">{{ content.dateText }}</div>
                <div v-if="content.uptimeText" class="tooltip-uptime">{{ content.uptimeText }}</div>
            </template>
        </Tooltip>
    </div>
</template>

<script>
import dayjs from "dayjs";
import Tooltip from "./Tooltip.vue";

export default {
    components: {
        Tooltip,
    },
    props: {
        /** ID of the monitor */
        monitorId: {
            type: Number,
            required: true,
        },
        /**
         * Array of per-day objects. If null, it is read from
         * $root.dailyUptimeList[monitorId].days.
         */
        dayList: {
            type: Array,
            default: null,
        },
    },
    data() {
        return {
            tooltipContent: null,
            tooltipX: 0,
            tooltipY: 0,
            tooltipPosition: "below",
            hoveredIndex: -1,
        };
    },
    computed: {
        /**
         * Resolve the day list, falling back to the shared root store.
         * @returns {object[]} Array of day buckets
         */
        days() {
            if (this.dayList !== null) {
                return this.dayList;
            }
            return this.$root.dailyUptimeList?.[this.monitorId]?.days ?? [];
        },

        /**
         * Accessible summary of the bar.
         * @returns {string} Aria label
         */
        ariaLabel() {
            const withData = this.days.filter((d) => d.level !== "empty");
            const down = this.days.filter((d) => d.level === "down" || d.level === "partial");
            return `Daily uptime history: ${withData.length} days, ${down.length} with downtime`;
        },
    },
    methods: {
        /**
         * Build the localized status text for a single day.
         * @param {object} day Day bucket
         * @returns {string} Status text
         */
        statusText(day) {
            if (day.level === "empty") {
                return this.$t("statusDayNoData");
            } else if (day.level === "ok") {
                return this.$t("statusDayNoDowntime");
            } else if (day.level === "partial") {
                return this.$t("statusDayPartialOutage", [day.downMinutes]);
            }
            return this.$t("statusDayDowntime", [day.downMinutes]);
        },

        /**
         * Show the styled tooltip for a hovered day.
         * @param {object} day Day bucket
         * @param {number} index Index of the day cell
         * @param {MouseEvent} event Mouse event
         * @returns {void}
         */
        showTooltip(day, index, event) {
            const rect = event.currentTarget.getBoundingClientRect();

            // Flip above the bar when there isn't enough room below.
            const spaceBelow = window.innerHeight - rect.bottom;
            if (spaceBelow < 90) {
                this.tooltipPosition = "above";
                this.tooltipY = rect.top - 10;
            } else {
                this.tooltipPosition = "below";
                this.tooltipY = rect.bottom + 10;
            }

            this.tooltipX = rect.left + rect.width / 2;
            this.hoveredIndex = index;
            this.tooltipContent = {
                statusText: this.statusText(day),
                statusClass: "status-" + day.level,
                dateText: dayjs.unix(day.timestamp).utc().format("MMM D, YYYY"),
                uptimeText: day.uptime !== null ? this.$t("Uptime") + ": " + (day.uptime * 100).toFixed(2) + "%" : "",
            };
        },

        /**
         * Hide the tooltip.
         * @returns {void}
         */
        hideTooltip() {
            this.tooltipContent = null;
            this.hoveredIndex = -1;
        },
    },
};
</script>

<style lang="scss" scoped>
@import "../assets/vars.scss";

.daily-status-bar {
    width: 100%;
}

.bars {
    display: flex;
    gap: 3px;
    width: 100%;
    align-items: stretch;
}

.day {
    flex: 1 1 0;
    min-width: 2px;
    height: 30px;
    border-radius: $border-radius;
    background-color: var(--bs-primary, #5cdd8b);
    transition: transform 0.12s ease-in-out, opacity 0.12s ease-in-out;
    cursor: pointer;

    &.hovered {
        transform: scaleY(1.18);
        opacity: 0.85;
    }

    &.level-ok {
        background-color: var(--bs-primary, #5cdd8b);
    }

    &.level-partial {
        background-color: var(--bs-warning, #ffc107);
    }

    &.level-down {
        background-color: var(--bs-danger, #dc3545);
    }

    &.level-empty {
        background-color: #f0f8ff;

        .dark & {
            background-color: #848484;
        }
    }
}

.word {
    color: $secondary-text;
    font-size: 12px;
    margin-top: 2px;
}

.connecting-line {
    flex-grow: 1;
    height: 1px;
    background-color: #ededed;
    margin-left: 10px;
    margin-right: 10px;
    margin-top: 2px;

    .dark & {
        background-color: #333;
    }
}

// Tooltip content (rendered inside the shared Tooltip wrapper)
.tooltip-status {
    font-size: 14px;
    font-weight: 600;
    margin-bottom: 4px;

    &.status-ok {
        color: $primary;
    }

    &.status-partial {
        color: $warning;
    }

    &.status-down {
        color: $danger;
    }

    &.status-empty {
        color: $secondary-text;
    }
}

.tooltip-date {
    color: #d1d5db;
    font-size: 13px;
}

.tooltip-uptime {
    color: #f3f4f6;
    font-size: 12px;
    margin-top: 4px;
    padding-top: 4px;
    border-top: 1px solid rgba(75, 85, 99, 0.3);
}
</style>
