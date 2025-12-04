import { api } from "../api/client";

export const getLists = async () => {
    const res = await api.get("/api/lists");
    return res.data;
};

export const createList = async (name: string) => {
    const res = await api.post("/api/lists", { name });
    return res.data;
};

export const deleteList = async (listId: string) => {
    const res = await api.delete(`/api/lists/${listId}`);
    return res.data;
};