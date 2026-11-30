package cc.lik.zenNavigator.navtab;

import com.nlf.calendar.Lunar;
import com.nlf.calendar.Solar;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.WeekFields;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;
import org.apache.commons.lang3.StringUtils;
import org.springframework.stereotype.Component;

/**
 * Lunar calendar, 42-cell month grid, and Chinese Almanac (黄历) powered by cn.6tail:lunar.
 */
@Component
public class NavTabCalendarService {

    private static final ZoneId ZONE = ZoneId.systemDefault();

    private static final Map<String, String> SOLAR_FESTIVALS = Map.ofEntries(
        Map.entry("1-1", "元旦"),
        Map.entry("2-14", "情人节"),
        Map.entry("3-8", "妇女节"),
        Map.entry("4-1", "愚人节"),
        Map.entry("5-1", "劳动节"),
        Map.entry("5-4", "青年节"),
        Map.entry("6-1", "儿童节"),
        Map.entry("7-1", "建党节"),
        Map.entry("8-1", "建军节"),
        Map.entry("9-10", "教师节"),
        Map.entry("10-1", "国庆节"),
        Map.entry("11-1", "万圣节"),
        Map.entry("12-24", "平安夜"),
        Map.entry("12-25", "圣诞节")
    );

    public Map<String, Object> monthGrid(int year, int month, int weekStart) {
        LocalDate now = LocalDate.now(ZONE);
        int y = (year >= 1900 && year <= 2100) ? year : now.getYear();
        int m = (month >= 1 && month <= 12) ? month : now.getMonthValue();
        int start = weekStart == 1 ? 1 : 0;

        LocalDate first = LocalDate.of(y, m, 1);
        int firstIsoDow = first.getDayOfWeek().getValue(); // 1=Mon..7=Sun
        int sunBased = firstIsoDow == 7 ? 0 : firstIsoDow;
        int lead = (7 + sunBased - start) % 7;

        LocalDate cursor = first.minusDays(lead);
        List<Map<String, Object>> days = new ArrayList<>(42);

        for (int i = 0; i < 42; i++) {
            LocalDate cur = cursor.plusDays(i);
            int dy = cur.getYear();
            int dm = cur.getMonthValue();
            int dd = cur.getDayOfMonth();
            int isoWeek = cur.getDayOfWeek().getValue();

            Solar solar = Solar.fromYmd(dy, dm, dd);
            Lunar lunar = solar.getLunar();

            String monthCn = lunar.getMonthInChinese() + "月";
            String dayCn = lunar.getDayInChinese();
            boolean isLeap = lunar.getMonth() < 0;
            String shortLunar = lunar.getDay() == 1
                ? (isLeap ? "闰" + monthCn : monthCn)
                : dayCn;

            String term = StringUtils.defaultString(lunar.getJieQi());
            String fest = festivalOf(dy, dm, dd, isoWeek, lunar);

            String dateKey = String.format("%04d-%02d-%02d", dy, dm, dd);
            NavTabHolidays.HolidayInfo holiday = NavTabHolidays.lookup(dateKey);

            Map<String, Object> item = new LinkedHashMap<>();
            item.put("d", dd);
            item.put("y", dy);
            item.put("m", dm);
            item.put("date", dateKey);
            item.put("cur", dm == m && dy == y);
            item.put("w", isoWeek);
            item.put("lunar", shortLunar);
            item.put("term", term);
            item.put("fest", fest);
            item.put("full", monthCn + dayCn);
            item.put("gz", lunar.getYearInGanZhi());
            item.put("animal", lunar.getYearShengXiao());
            item.put("doy", cur.getDayOfYear());
            item.put("woy", cur.get(WeekFields.ISO.weekOfWeekBasedYear()));
            item.put("off", holiday == null ? null : (holiday.off() ? 1 : 0));
            item.put("hname", holiday == null ? "" : holiday.name());
            days.add(item);
        }

        Map<String, Object> res = new LinkedHashMap<>();
        res.put("code", 1);
        res.put("y", y);
        res.put("m", m);
        res.put("today", now.toString());
        res.put("start", start);
        res.put("days", days);
        return res;
    }

    public Map<String, Object> dayAlmanac(int year, int month, int day) {
        LocalDate now = LocalDate.now(ZONE);
        int y = (year >= 1900 && year <= 2100) ? year : now.getYear();
        int m = (month >= 1 && month <= 12) ? month : now.getMonthValue();
        int maxDay = LocalDate.of(y, m, 1).lengthOfMonth();
        int d = (day >= 1 && day <= maxDay) ? day : Math.min(now.getDayOfMonth(), maxDay);

        Map<String, Object> almanac = new LinkedHashMap<>();
        try {
            Solar solar = Solar.fromYmd(y, m, d);
            Lunar lunar = solar.getLunar();

            List<String> fests = new ArrayList<>();
            if (solar.getFestivals() != null) {
                fests.addAll(solar.getFestivals());
            }
            if (lunar.getFestivals() != null) {
                fests.addAll(lunar.getFestivals());
            }

            almanac.put("xingzuo", safe(solar::getXingZuo, "座"));
            almanac.put("gzYear", safe(lunar::getYearInGanZhi, "") + "（" + safe(lunar::getYearShengXiao, "") + "）年");
            almanac.put("gzMonth", safe(lunar::getMonthInGanZhi, "月"));
            almanac.put("gzDay", safe(lunar::getDayInGanZhi, "日"));
            almanac.put("zhiXing", safe(lunar::getZhiXing, ""));
            almanac.put("xiu", safe(lunar::getXiu, ""));
            almanac.put("yuexiang", safe(lunar::getYueXiang, ""));
            almanac.put("wuhou", safe(lunar::getWuHou, ""));
            almanac.put("yi", filterNonBlank(lunar.getDayYi()));
            almanac.put("ji", filterNonBlank(lunar.getDayJi()));
            almanac.put("xi", safe(lunar::getDayPositionXiDesc, ""));
            almanac.put("yangGui", safe(lunar::getDayPositionYangGuiDesc, ""));
            almanac.put("yinGui", safe(lunar::getDayPositionYinGuiDesc, ""));
            almanac.put("fu", safe(lunar::getDayPositionFuDesc, ""));
            almanac.put("cai", safe(lunar::getDayPositionCaiDesc, ""));
            almanac.put("chong", safe(lunar::getDayChongDesc, ""));
            almanac.put("sha", safe(lunar::getDaySha, ""));
            almanac.put("fest", String.join(" ", filterNonBlank(fests)));
        } catch (Exception ignored) {
            // Return empty almanac map gracefully on edge dates
        }

        Map<String, Object> res = new LinkedHashMap<>();
        res.put("code", 1);
        res.put("y", y);
        res.put("m", m);
        res.put("d", d);
        res.put("almanac", almanac);
        return res;
    }

    public LocalDate lunarToNextSolar(int lunarMonth, int lunarDay) {
        try {
            LocalDate today = LocalDate.now(ZONE);
            Lunar todayLunar = Solar.fromYmd(today.getYear(), today.getMonthValue(), today.getDayOfMonth()).getLunar();
            int lunarYear = todayLunar.getYear();
            Solar s = Lunar.fromYmd(lunarYear, lunarMonth, lunarDay).getSolar();
            LocalDate cand = LocalDate.of(s.getYear(), s.getMonth(), s.getDay());
            if (!cand.isAfter(today)) {
                Solar next = Lunar.fromYmd(lunarYear + 1, lunarMonth, lunarDay).getSolar();
                cand = LocalDate.of(next.getYear(), next.getMonth(), next.getDay());
            }
            return cand;
        } catch (Exception e) {
            return null;
        }
    }

    public TodayCardInfo todayCardInfo() {
        LocalDate now = LocalDate.now(ZONE);
        Solar solar = Solar.fromYmd(now.getYear(), now.getMonthValue(), now.getDayOfMonth());
        Lunar lunar = solar.getLunar();

        String[] weeks = {"", "周一", "周二", "周三", "周四", "周五", "周六", "周日"};
        int isoWeek = now.getDayOfWeek().getValue();
        String weekShort = weeks[isoWeek];
        boolean isRed = isoWeek == 6 || isoWeek == 7;

        String monthCn = lunar.getMonthInChinese() + "月";
        String term = StringUtils.defaultString(lunar.getJieQi());
        String sub = !term.isEmpty() ? term : lunar.getDayInChinese();
        NavTabHolidays.HolidayInfo holiday = NavTabHolidays.lookup(now.toString());

        return new TodayCardInfo(
            now.getYear(),
            now.getMonthValue(),
            now.getDayOfMonth(),
            weekShort,
            isRed,
            now.getDayOfYear(),
            now.get(WeekFields.ISO.weekOfWeekBasedYear()),
            monthCn + sub,
            holiday
        );
    }

    public record TodayCardInfo(
        int year,
        int month,
        int day,
        String weekShort,
        boolean isRed,
        int dayOfYear,
        int weekOfYear,
        String lunarLabel,
        NavTabHolidays.HolidayInfo holiday
    ) {
    }

    private static String festivalOf(int y, int m, int d, int isoWeek, Lunar lunar) {
        String solarFest = SOLAR_FESTIVALS.get(m + "-" + d);
        if (solarFest != null) {
            return solarFest;
        }
        if (m == 11 && isoWeek == 4 && d >= 22 && d <= 28) {
            return "感恩节";
        }
        if (m == 5 && isoWeek == 7 && d >= 8 && d <= 14) {
            return "母亲节";
        }
        if (m == 6 && isoWeek == 7 && d >= 15 && d <= 21) {
            return "父亲节";
        }
        List<String> lunarFests = lunar.getFestivals();
        if (lunarFests != null && !lunarFests.isEmpty()) {
            return lunarFests.get(0);
        }
        return "";
    }

    private static String safe(Supplier<String> fn, String suffix) {
        try {
            String v = fn.get();
            return StringUtils.isNotBlank(v) ? v + suffix : "";
        } catch (Exception e) {
            return "";
        }
    }

    private static List<String> filterNonBlank(List<String> list) {
        if (list == null) {
            return List.of();
        }
        return list.stream().filter(StringUtils::isNotBlank).toList();
    }
}
