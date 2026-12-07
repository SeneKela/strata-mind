/** Minimal `obsidian` module for unit tests of non-UI code. */
export const requestUrl = async (): Promise<never> => {
	throw new Error("requestUrl is not available in tests");
};
