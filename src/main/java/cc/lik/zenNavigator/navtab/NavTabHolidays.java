package cc.lik.zenNavigator.navtab;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;

/**
 * 2025 ~ 2027 Chinese statutory holidays and adjusted workdays (1:1 port of NavTab Holidays).
 */
public final class NavTabHolidays {

    public record HolidayInfo(String name, boolean off) {
    }

    private static final Map<String, HolidayInfo> DAYS;

    static {
        Map<String, HolidayInfo> m = new LinkedHashMap<>();
        // 2025
        m.put("2025-01-01", new HolidayInfo("元旦", true));
        m.put("2025-01-26", new HolidayInfo("春节", false));
        m.put("2025-01-28", new HolidayInfo("春节", true));
        m.put("2025-01-29", new HolidayInfo("春节", true));
        m.put("2025-01-30", new HolidayInfo("春节", true));
        m.put("2025-01-31", new HolidayInfo("春节", true));
        m.put("2025-02-01", new HolidayInfo("春节", true));
        m.put("2025-02-02", new HolidayInfo("春节", true));
        m.put("2025-02-03", new HolidayInfo("春节", true));
        m.put("2025-02-04", new HolidayInfo("春节", true));
        m.put("2025-02-08", new HolidayInfo("春节", false));
        m.put("2025-04-04", new HolidayInfo("清明节", true));
        m.put("2025-04-05", new HolidayInfo("清明节", true));
        m.put("2025-04-06", new HolidayInfo("清明节", true));
        m.put("2025-04-27", new HolidayInfo("劳动节", false));
        m.put("2025-05-01", new HolidayInfo("劳动节", true));
        m.put("2025-05-02", new HolidayInfo("劳动节", true));
        m.put("2025-05-03", new HolidayInfo("劳动节", true));
        m.put("2025-05-04", new HolidayInfo("劳动节", true));
        m.put("2025-05-05", new HolidayInfo("劳动节", true));
        m.put("2025-05-31", new HolidayInfo("端午节", true));
        m.put("2025-06-01", new HolidayInfo("端午节", true));
        m.put("2025-06-02", new HolidayInfo("端午节", true));
        m.put("2025-09-28", new HolidayInfo("国庆节、中秋节", false));
        m.put("2025-10-01", new HolidayInfo("国庆节、中秋节", true));
        m.put("2025-10-02", new HolidayInfo("国庆节、中秋节", true));
        m.put("2025-10-03", new HolidayInfo("国庆节、中秋节", true));
        m.put("2025-10-04", new HolidayInfo("国庆节、中秋节", true));
        m.put("2025-10-05", new HolidayInfo("国庆节、中秋节", true));
        m.put("2025-10-06", new HolidayInfo("国庆节、中秋节", true));
        m.put("2025-10-07", new HolidayInfo("国庆节、中秋节", true));
        m.put("2025-10-08", new HolidayInfo("国庆节、中秋节", true));
        m.put("2025-10-11", new HolidayInfo("国庆节、中秋节", false));

        // 2026
        m.put("2026-01-01", new HolidayInfo("元旦", true));
        m.put("2026-01-02", new HolidayInfo("元旦", true));
        m.put("2026-01-03", new HolidayInfo("元旦", true));
        m.put("2026-01-04", new HolidayInfo("元旦", false));
        m.put("2026-02-14", new HolidayInfo("春节", false));
        m.put("2026-02-15", new HolidayInfo("春节", true));
        m.put("2026-02-16", new HolidayInfo("春节", true));
        m.put("2026-02-17", new HolidayInfo("春节", true));
        m.put("2026-02-18", new HolidayInfo("春节", true));
        m.put("2026-02-19", new HolidayInfo("春节", true));
        m.put("2026-02-20", new HolidayInfo("春节", true));
        m.put("2026-02-21", new HolidayInfo("春节", true));
        m.put("2026-02-22", new HolidayInfo("春节", true));
        m.put("2026-02-23", new HolidayInfo("春节", true));
        m.put("2026-02-28", new HolidayInfo("春节", false));
        m.put("2026-04-04", new HolidayInfo("清明节", true));
        m.put("2026-04-05", new HolidayInfo("清明节", true));
        m.put("2026-04-06", new HolidayInfo("清明节", true));
        m.put("2026-05-01", new HolidayInfo("劳动节", true));
        m.put("2026-05-02", new HolidayInfo("劳动节", true));
        m.put("2026-05-03", new HolidayInfo("劳动节", true));
        m.put("2026-05-04", new HolidayInfo("劳动节", true));
        m.put("2026-05-05", new HolidayInfo("劳动节", true));
        m.put("2026-05-09", new HolidayInfo("劳动节", false));
        m.put("2026-06-19", new HolidayInfo("端午节", true));
        m.put("2026-06-20", new HolidayInfo("端午节", true));
        m.put("2026-06-21", new HolidayInfo("端午节", true));
        m.put("2026-09-20", new HolidayInfo("国庆节", false));
        m.put("2026-09-25", new HolidayInfo("中秋节", true));
        m.put("2026-09-26", new HolidayInfo("中秋节", true));
        m.put("2026-09-27", new HolidayInfo("中秋节", true));
        m.put("2026-10-01", new HolidayInfo("国庆节", true));
        m.put("2026-10-02", new HolidayInfo("国庆节", true));
        m.put("2026-10-03", new HolidayInfo("国庆节", true));
        m.put("2026-10-04", new HolidayInfo("国庆节", true));
        m.put("2026-10-05", new HolidayInfo("国庆节", true));
        m.put("2026-10-06", new HolidayInfo("国庆节", true));
        m.put("2026-10-07", new HolidayInfo("国庆节", true));
        m.put("2026-10-10", new HolidayInfo("国庆节", false));

        // 2027
        m.put("2027-01-01", new HolidayInfo("元旦", true));
        m.put("2027-01-02", new HolidayInfo("元旦", true));
        m.put("2027-01-03", new HolidayInfo("元旦", true));
        m.put("2027-01-31", new HolidayInfo("春节", false));
        m.put("2027-02-05", new HolidayInfo("春节", true));
        m.put("2027-02-06", new HolidayInfo("春节", true));
        m.put("2027-02-07", new HolidayInfo("春节", true));
        m.put("2027-02-08", new HolidayInfo("春节", true));
        m.put("2027-02-09", new HolidayInfo("春节", true));
        m.put("2027-02-10", new HolidayInfo("春节", true));
        m.put("2027-02-11", new HolidayInfo("春节", true));
        m.put("2027-02-12", new HolidayInfo("春节", true));
        m.put("2027-02-13", new HolidayInfo("春节", true));
        m.put("2027-02-14", new HolidayInfo("春节", false));
        m.put("2027-04-03", new HolidayInfo("清明节", true));
        m.put("2027-04-04", new HolidayInfo("清明节", true));
        m.put("2027-04-05", new HolidayInfo("清明节", true));
        m.put("2027-05-01", new HolidayInfo("劳动节", true));
        m.put("2027-05-02", new HolidayInfo("劳动节", true));
        m.put("2027-05-03", new HolidayInfo("劳动节", true));
        m.put("2027-05-04", new HolidayInfo("劳动节", true));
        m.put("2027-05-05", new HolidayInfo("劳动节", true));
        m.put("2027-05-08", new HolidayInfo("劳动节", false));
        m.put("2027-06-09", new HolidayInfo("端午节", true));
        m.put("2027-09-15", new HolidayInfo("中秋节", true));
        m.put("2027-09-26", new HolidayInfo("国庆节", false));
        m.put("2027-10-01", new HolidayInfo("国庆节", true));
        m.put("2027-10-02", new HolidayInfo("国庆节", true));
        m.put("2027-10-03", new HolidayInfo("国庆节", true));
        m.put("2027-10-04", new HolidayInfo("国庆节", true));
        m.put("2027-10-05", new HolidayInfo("国庆节", true));
        m.put("2027-10-06", new HolidayInfo("国庆节", true));
        m.put("2027-10-07", new HolidayInfo("国庆节", true));
        m.put("2027-10-09", new HolidayInfo("国庆节", false));

        DAYS = Collections.unmodifiableMap(m);
    }

    private NavTabHolidays() {
    }

    public static HolidayInfo lookup(String yyyyMmDd) {
        return DAYS.get(yyyyMmDd);
    }

    public static Map<String, String> clientMap() {
        Map<String, String> out = new LinkedHashMap<>();
        DAYS.forEach((date, info) -> out.put(date, (info.off() ? "r" : "w") + info.name()));
        return out;
    }

    public static List<Integer> years() {
        Set<Integer> set = new TreeSet<>();
        for (String date : DAYS.keySet()) {
            set.add(Integer.parseInt(date.substring(0, 4)));
        }
        return new ArrayList<>(set);
    }
}
