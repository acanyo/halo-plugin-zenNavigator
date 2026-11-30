<script lang="ts" setup>
import type { NavGroup } from "@/types";
import { axiosInstance } from "@halo-dev/api-client";
import { Dialog, Toast, VButton, VEmpty, VLoading, VSpace } from "@halo-dev/components";
import { useQuery } from "@tanstack/vue-query";
import { ref } from "vue";

interface AdminUserBookmark {
  resourceName: string;
  owner: string;
  linkId: number;
  name: string;
  url: string;
  icon: string;
  description: string;
  note: string;
  updatedAt: string;
}

const props = defineProps<{
  groups: NavGroup[];
}>();

const emit = defineEmits<{
  (event: "promoted"): void;
}>();

const ownerFilter = ref("");
const keyword = ref("");
const promotingId = ref("");

const { data, isLoading, refetch } = useQuery<{
  items: AdminUserBookmark[];
  owners: string[];
  total: number;
}>({
  queryKey: ["plugin:zen-navigator:admin-user-bookmarks", ownerFilter, keyword],
  queryFn: async () => {
    const { data: res } = await axiosInstance.get(
      "/apis/api.zenNavigator.lik.cc/v1alpha1/admin-user-bookmarks",
      {
        params: {
          owner: ownerFilter.value || undefined,
          keyword: keyword.value || undefined,
        },
      }
    );
    return res;
  },
  refetchOnWindowFocus: false,
});

const handlePromote = async (bm: AdminUserBookmark) => {
  promotingId.value = bm.resourceName;
  try {
    const targetGroup = props.groups[0]?.metadata.name || "";
    const { data: res } = await axiosInstance.post(
      "/apis/api.zenNavigator.lik.cc/v1alpha1/navsites-import",
      {
        defaultGroupName: targetGroup,
        skipDuplicates: true,
        items: [
          {
            name: bm.name,
            url: bm.url,
            desc: bm.description,
            icon: bm.icon,
          },
        ],
      }
    );
    if (res.imported > 0) {
      Toast.success(`已将「${bm.name}」收录到公共站库`);
      emit("promoted");
    } else {
      Toast.info("公共站库中已存在相同网址");
    }
  } catch (e) {
    console.error(e);
    Toast.error("收录失败");
  } finally {
    promotingId.value = "";
  }
};

const handleDelete = (bm: AdminUserBookmark) => {
  Dialog.warning({
    title: `删除用户「${bm.owner}」保存的「${bm.name}」？`,
    description: "删除后该用户的私人书签将被移除，且无法恢复。",
    confirmType: "danger",
    onConfirm: async () => {
      try {
        await axiosInstance.delete(
          `/apis/api.zenNavigator.lik.cc/v1alpha1/admin-user-bookmarks/${bm.resourceName}`
        );
        Toast.success("已删除该用户书签");
        refetch();
        emit("promoted");
      } catch (e) {
        console.error(e);
        Toast.error("删除失败");
      }
    },
  });
};

const formatDate = (iso: string) => {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("zh-CN", {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
};

const firstChar = (name: string) => (name?.trim() ? Array.from(name.trim())[0].toUpperCase() : "B");
</script>

<template>
  <div class="zn-ub">
    <div class="zn-ub-bar">
      <div class="zn-ub-filters">
        <select v-model="ownerFilter" class="zn-ub-select">
          <option value="">全部用户</option>
          <option v-for="o in data?.owners || []" :key="o" :value="o">@{{ o }}</option>
        </select>
        <input
          v-model="keyword"
          type="search"
          placeholder="搜索用户名、书签名称或网址…"
          class="zn-ub-search"
        />
      </div>
      <VButton size="xs" @click="refetch()">刷新</VButton>
    </div>

    <div v-if="isLoading" class="zn-ub-loading">
      <VLoading />
    </div>

    <div v-else-if="!data?.items?.length" class="zn-ub-empty">
      <VEmpty
        title="暂无用户私人书签"
        message="登录用户在前台导航页通过「手动添加」保存的个人书签将在此汇总展示，支持一键收录至公共站库。"
      />
    </div>

    <div v-else class="zn-ub-table-wrap">
      <table class="zn-ub-table">
        <thead>
          <tr>
            <th>书签</th>
            <th>所属用户</th>
            <th>简介 / 备注</th>
            <th>更新时间</th>
            <th style="text-align: right">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="bm in data.items" :key="bm.resourceName">
            <td>
              <div class="zn-ub-site">
                <div class="zn-ub-ico">
                  <img
                    v-if="bm.icon"
                    :src="bm.icon"
                    alt=""
                    referrerpolicy="no-referrer"
                    @error="($event.target as HTMLImageElement).style.display = 'none'"
                  />
                  <span>{{ firstChar(bm.name) }}</span>
                </div>
                <div class="zn-ub-site-text">
                  <div class="zn-ub-name">{{ bm.name }}</div>
                  <a :href="bm.url" target="_blank" rel="noopener noreferrer" class="zn-ub-url">
                    {{ bm.url }}
                  </a>
                </div>
              </div>
            </td>
            <td>
              <span class="zn-ub-owner">@{{ bm.owner }}</span>
            </td>
            <td>
              <div class="zn-ub-desc">{{ bm.description || bm.note || "—" }}</div>
            </td>
            <td class="zn-ub-time">{{ formatDate(bm.updatedAt) }}</td>
            <td style="text-align: right">
              <VSpace>
                <VButton
                  v-permission="['plugin:zen-navigator:manage']"
                  size="xs"
                  :loading="promotingId === bm.resourceName"
                  @click="handlePromote(bm)"
                >
                  收录到公共站库
                </VButton>
                <VButton
                  v-permission="['plugin:zen-navigator:manage']"
                  size="xs"
                  type="danger"
                  @click="handleDelete(bm)"
                >
                  删除
                </VButton>
              </VSpace>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<style scoped>
.zn-ub {
  background: #ffffff;
  border: 1px solid #e5e7eb;
  border-radius: 12px;
  overflow: hidden;
}
.zn-ub-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 16px;
  background: #f8fafc;
  border-bottom: 1px solid #e5e7eb;
}
.zn-ub-filters {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.zn-ub-select,
.zn-ub-search {
  height: 32px;
  padding: 0 10px;
  border: 1px solid #d1d5db;
  border-radius: 8px;
  background: #ffffff;
  font-size: 12.5px;
  color: #1e293b;
  outline: none;
}
.zn-ub-search {
  width: 240px;
}
.zn-ub-select:focus,
.zn-ub-search:focus {
  border-color: #2563eb;
}
.zn-ub-loading,
.zn-ub-empty {
  padding: 28px 16px;
}
.zn-ub-table-wrap {
  overflow-x: auto;
}
.zn-ub-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}
.zn-ub-table th {
  text-align: left;
  padding: 10px 14px;
  font-size: 12px;
  font-weight: 600;
  color: #64748b;
  background: #fafafa;
  border-bottom: 1px solid #f1f5f9;
}
.zn-ub-table td {
  padding: 10px 14px;
  border-bottom: 1px solid #f1f5f9;
  vertical-align: middle;
}
.zn-ub-table tr:last-child td {
  border-bottom: 0;
}
.zn-ub-site {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 220px;
}
.zn-ub-ico {
  position: relative;
  width: 34px;
  height: 34px;
  border-radius: 9px;
  background: #f1f5f9;
  border: 1px solid #e2e8f0;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  flex-shrink: 0;
  font-size: 13px;
  font-weight: 600;
  color: #475569;
}
.zn-ub-ico img {
  position: absolute;
  inset: 5px;
  width: 22px;
  height: 22px;
  object-fit: contain;
  background: #f1f5f9;
}
.zn-ub-site-text {
  min-width: 0;
}
.zn-ub-name {
  font-weight: 500;
  color: #0f172a;
}
.zn-ub-url {
  display: block;
  max-width: 260px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: #2563eb;
  text-decoration: none;
}
.zn-ub-url:hover {
  text-decoration: underline;
}
.zn-ub-owner {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 999px;
  background: #eff6ff;
  color: #1d4ed8;
  font-size: 12px;
  font-weight: 500;
}
.zn-ub-desc {
  max-width: 240px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: #64748b;
}
.zn-ub-time {
  font-size: 12px;
  color: #94a3b8;
  white-space: nowrap;
}
</style>
