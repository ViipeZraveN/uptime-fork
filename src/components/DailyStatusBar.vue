<template>
    <div class="daily-status-bar">
        <div class="bars" :aria-label="ariaLabel" role="img">
            <div
                v-for="(day, index) in days"
                :key="index"
                class="day"
                :class="'level-' + day.level"
                :title="dayTitle(day)"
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
    </div>
</template>

<script>
import dayjs from "dayjs";

export default {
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
         * Build the hover tooltip text for a single day.
         * @param {object} day Day bucket
         * @returns {string} Tooltip text
         */
        dayTitle(day) {
            const date = dayjs.unix(day.timestamp).utc().format("YYYY-MM-DD");

            let status;
            if (day.level === "empty") {
                status = this.$t("statusDayNoData");
            } else if (day.level === "ok") {
                status = this.$t("statusDayNoDowntime");
            } else if (day.level === "partial") {
                status = this.$t("statusDayPartialOutage", [day.downMinutes]);
            } else {
                status = this.$t("statusDayDowntime", [day.downMinutes]);
            }

            return `${date} — ${status}`;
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
    gap: 2px;
    width: 100%;
    align-items: stretch;
}

.day {
    flex: 1 1 0;
    min-width: 2px;
    height: 30px;
    border-radius: $border-radius;
    background-color: var(--bs-primary, #5cdd8b);
    transition: transform 0.15s ease-in-out;
    cursor: pointer;

    &:hover {
        transform: scaleY(1.15);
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
</style>
