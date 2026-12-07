// Fails when src/ uses an API marked @deprecated in its type declarations (e.g. Obsidian's typings).
import ts from "typescript";
const cfg = ts.getParsedCommandLineOfConfigFile("tsconfig.json", {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => {} });
const program = ts.createProgram(cfg.fileNames.filter((f) => f.includes("/src/")), cfg.options);
const checker = program.getTypeChecker();
const hits = [];
for (const sf of program.getSourceFiles()) {
	if (sf.isDeclarationFile || !sf.fileName.includes("/src/")) continue;
	const visit = (node) => {
		if (ts.isIdentifier(node) && !(node.parent && ts.isPropertyDeclaration(node.parent) && node.parent.name === node) && !(node.parent && ts.isMethodDeclaration(node.parent) && node.parent.name === node)) {
			let sym = checker.getSymbolAtLocation(node);
			if (sym && sym.flags & ts.SymbolFlags.Alias) sym = checker.getAliasedSymbol(sym);
			const decls = sym?.getDeclarations() ?? [];
			const sig = ts.isCallExpression(node.parent) || (ts.isPropertyAccessExpression(node.parent) && ts.isCallExpression(node.parent.parent)) ? checker.getResolvedSignature(ts.isCallExpression(node.parent) ? node.parent : node.parent.parent) : undefined;
			const tagged = (d) => d && ts.getJSDocTags(d).some((t) => t.tagName.text === "deprecated");
			const all = decls.length && decls.every((d) => tagged(d));
			const sigDep = sig?.getDeclaration() && tagged(sig.getDeclaration());
			if ((all || sigDep) && decls.some((d) => d.getSourceFile().isDeclarationFile)) {
				const { line } = sf.getLineAndCharacterOfPosition(node.getStart());
				hits.push(`${sf.fileName.split("/src/")[1]}:${line + 1} ${node.text}`);
			}
		}
		ts.forEachChild(node, visit);
	};
	visit(sf);
}
if (hits.length) {
	console.error("Deprecated API use:\n  src/" + hits.join("\n  src/"));
	process.exit(1);
}
console.log("No deprecated API use.");
